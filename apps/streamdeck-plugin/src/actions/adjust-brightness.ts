export type PluginSettings = {
  baseUrl?: string;
  monitorId?: string;
  monitorName?: string;
};

export type MonitorSummary = {
  id: string;
  name: string;
  backend: string;
  brightness: number;
  min: number;
  max: number;
  reachable: boolean;
};

const HOST_DEFAULTS = {
  baseUrl: "http://127.0.0.1:45683",
};
const DialCommitDelayMs = 180;

type DisplayState = {
  brightness: number;
  max: number;
  min: number;
  monitorId: string;
  title: string;
};

type PendingAdjustment = {
  brightness: number;
  settings: Required<PluginSettings>;
  timeout: ReturnType<typeof setTimeout>;
};

type CommitState = {
  inFlight: boolean;
  latest?: {
    brightness: number;
    settings: Required<PluginSettings>;
  };
};

export class AdjustBrightnessAction {
  private readonly contexts = new Map<string, PluginSettings>();
  private readonly displayStates = new Map<string, DisplayState>();
  private readonly commitStates = new Map<string, CommitState>();
  private readonly pendingAdjustments = new Map<string, PendingAdjustment>();
  private socket: WebSocket | null = null;

  attachSocket(socket: WebSocket) {
    this.socket = socket;
  }

  async handleWillAppear(context: string, settings: PluginSettings | undefined) {
    this.contexts.set(context, settings ?? {});
    await this.syncContext(context);
  }

  async handleDidReceiveSettings(context: string, settings: PluginSettings | undefined) {
    this.contexts.set(context, settings ?? {});
    await this.syncContext(context);
  }

  async handleKeyUp(context: string, settings: PluginSettings | undefined) {
    this.rememberSettings(context, settings);
    await this.applyStep(context, 10, true);
  }

  async handleDialDown(context: string, settings: PluginSettings | undefined) {
    this.rememberSettings(context, settings);
    await this.syncContext(context);
  }

  async handleDialRotate(context: string, ticks: number, settings: PluginSettings | undefined) {
    this.rememberSettings(context, settings);
    await this.applyStep(context, ticks * 2);
  }

  async handleDialUp(context: string, settings: PluginSettings | undefined) {
    this.rememberSettings(context, settings);
    await this.flushPendingAdjustment(context);
  }

  async handleInspectorSettings(context: string, settings: PluginSettings) {
    this.contexts.set(context, settings);
    this.send("setSettings", context, settings);
    await this.syncContext(context);
    this.send("sendToPropertyInspector", context, {
      saved: true,
      settings,
    });
  }

  private async syncContext(context: string) {
    const settings = this.resolveSettings(context);
    const monitors = await this.fetchMonitors(settings);
    const reachableMonitors = monitors.filter((monitor) => monitor.reachable);
    const activeMonitor = this.resolveMonitor(context, settings, monitors);

    if (settings.monitorId === "") {
      if (reachableMonitors.length === 0) {
        this.setDisplay(context, "No monitor", 0);
        return;
      }

      const brightness = getAverageBrightnessPercent(reachableMonitors);
      this.setDisplay(context, "All displays", brightness, 0, 100, "");
      return;
    }

    if (!activeMonitor) {
      this.setDisplay(context, "No monitor", 0);
      return;
    }

    this.setDisplay(context, activeMonitor.name, activeMonitor.brightness, activeMonitor.min, activeMonitor.max, activeMonitor.id);
  }

  private async applyStep(context: string, delta: number, commitImmediately = false) {
    const existingState = this.displayStates.get(context);

    if (existingState) {
      const settings = this.resolveSettings(context);
      const brightness = clamp(existingState.brightness + delta, existingState.min, existingState.max);
      this.setDisplay(context, existingState.title, brightness, existingState.min, existingState.max, existingState.monitorId);

      if (commitImmediately) {
        await this.commitBrightness(context, settings, brightness);
      } else {
        this.scheduleBrightnessCommit(context, settings, brightness);
      }

      return;
    }

    const settings = this.resolveSettings(context);
    const monitors = await this.fetchMonitors(settings);
    const reachableMonitors = monitors.filter((monitor) => monitor.reachable);
    const activeMonitor = this.resolveMonitor(context, settings, monitors);

    if (settings.monitorId === "") {
      if (reachableMonitors.length === 0) {
        this.setDisplay(context, "Offline", 0);
        return;
      }

      const brightness = clamp(getAverageBrightnessPercent(reachableMonitors) + delta, 0, 100);
      this.setDisplay(context, "All displays", brightness, 0, 100, "");
      if (commitImmediately) {
        await this.commitBrightness(context, settings, brightness);
      } else {
        this.scheduleBrightnessCommit(context, settings, brightness);
      }
      return;
    }

    if (!activeMonitor || !activeMonitor.reachable) {
      this.setDisplay(context, "Offline", 0);
      return;
    }

    const brightness = clamp(activeMonitor.brightness + delta, activeMonitor.min, activeMonitor.max);
    this.setDisplay(context, activeMonitor.name, brightness, activeMonitor.min, activeMonitor.max, activeMonitor.id);
    if (commitImmediately) {
      await this.commitBrightness(context, settings, brightness);
    } else {
      this.scheduleBrightnessCommit(context, settings, brightness);
    }
  }

  private scheduleBrightnessCommit(context: string, settings: Required<PluginSettings>, brightness: number) {
    const pending = this.pendingAdjustments.get(context);

    if (pending) {
      clearTimeout(pending.timeout);
    }

    const timeout = setTimeout(() => {
      void this.flushPendingAdjustment(context);
    }, DialCommitDelayMs);

    this.pendingAdjustments.set(context, {
      brightness,
      settings,
      timeout,
    });
  }

  private async flushPendingAdjustment(context: string) {
    const pending = this.pendingAdjustments.get(context);

    if (!pending) {
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingAdjustments.delete(context);
    await this.commitBrightness(context, pending.settings, pending.brightness);
  }

  private async commitBrightness(context: string, settings: Required<PluginSettings>, brightness: number) {
    const commitState = this.commitStates.get(context) ?? { inFlight: false };

    if (commitState.inFlight) {
      commitState.latest = { brightness, settings };
      this.commitStates.set(context, commitState);
      return;
    }

    commitState.inFlight = true;
    this.commitStates.set(context, commitState);

    try {
      await this.sendBrightness(context, settings, brightness);
    } finally {
      commitState.inFlight = false;
      const latest = commitState.latest;
      commitState.latest = undefined;

      if (latest && latest.brightness !== brightness) {
        this.commitStates.set(context, commitState);
        void this.commitBrightness(context, latest.settings, latest.brightness);
      } else {
        this.commitStates.set(context, commitState);
      }
    }
  }

  private async sendBrightness(context: string, settings: Required<PluginSettings>, brightness: number) {
    const displayState = this.displayStates.get(context);
    const monitorId = displayState?.monitorId || settings.monitorId;
    const url = monitorId
      ? `${settings.baseUrl}/monitors/${monitorId}/brightness`
      : `${settings.baseUrl}/monitors/brightness`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ brightness }),
    });

    if (!response.ok) {
      this.setDisplay(context, "Host error", 0);
      return;
    }

    this.setDisplay(
      context,
      displayState?.title ?? "Brightness",
      brightness,
      displayState?.min ?? 0,
      displayState?.max ?? 100,
      monitorId,
    );
  }

  private async fetchMonitors(settings: Required<PluginSettings>): Promise<MonitorSummary[]> {
    try {
      const response = await fetch(`${settings.baseUrl}/monitors`, {
      });

      if (!response.ok) {
        return [];
      }

      return (await response.json()) as MonitorSummary[];
    } catch {
      return [];
    }
  }

  private resolveSettings(context: string): Required<PluginSettings> {
    const saved = this.contexts.get(context) ?? {};
    return {
      baseUrl: saved.baseUrl || HOST_DEFAULTS.baseUrl,
      monitorId: saved.monitorId || "",
      monitorName: saved.monitorName || "",
    };
  }

  private rememberSettings(context: string, settings: PluginSettings | undefined) {
    if (settings) {
      this.contexts.set(context, settings);
    }
  }

  private resolveMonitor(
    context: string,
    settings: Required<PluginSettings>,
    monitors: MonitorSummary[],
  ) {
    const monitorById = monitors.find((monitor) => monitor.id === settings.monitorId);

    if (monitorById) {
      return monitorById;
    }

    if (!settings.monitorName) {
      return undefined;
    }

    const monitorByName = monitors.find((monitor) => monitor.name === settings.monitorName);

    if (monitorByName) {
      const updatedSettings = {
        ...settings,
        monitorId: monitorByName.id,
        monitorName: monitorByName.name,
      };
      this.contexts.set(context, updatedSettings);
      this.send("setSettings", context, updatedSettings);
    }

    return monitorByName;
  }

  private setDisplay(context: string, title: string, brightness: number, min = 0, max = 100, monitorId = "") {
    const value = `${brightness}`;
    const indicator = max > min ? Math.round(((brightness - min) / (max - min)) * 100) : 0;
    this.displayStates.set(context, {
      brightness,
      max,
      min,
      monitorId,
      title,
    });

    this.send("setTitle", context, { title: `${title}\n${value}`, target: 0 });
    this.send("setFeedback", context, {
      title,
      value,
      indicator: {
        value: clamp(indicator, 0, 100),
      },
    });
  }

  private send(event: string, context: string, payload: unknown) {
    this.socket?.send(
      JSON.stringify({
        event,
        context,
        payload,
      }),
    );
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function getAverageBrightnessPercent(monitors: MonitorSummary[]) {
  const total = monitors.reduce((sum, monitor) => sum + getBrightnessPercent(monitor), 0);
  return Math.round(total / monitors.length);
}

function getBrightnessPercent(monitor: MonitorSummary) {
  if (monitor.max <= monitor.min) {
    return 0;
  }

  return clamp(Math.round(((monitor.brightness - monitor.min) / (monitor.max - monitor.min)) * 100), 0, 100);
}
