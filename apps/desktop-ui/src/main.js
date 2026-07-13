import { defaultHostConfig } from "@monitor-control/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./styles.css";
const appRoot = document.querySelector("#app");
if (!appRoot) {
    throw new Error("App root not found.");
}
const app = appRoot;
const isQuickPanel = getCurrentWindow().label === "quick";
const state = {
    monitors: [],
    loading: true,
    error: "",
};
const api = {
    async getMonitors() {
        const response = await fetch(`${defaultHostConfig.baseUrl}/monitors`);
        if (!response.ok) {
            throw new Error(`Host returned ${response.status}.`);
        }
        return response.json();
    },
    async setBrightness(monitorId, brightness) {
        const response = await fetch(`${defaultHostConfig.baseUrl}/monitors/${monitorId}/brightness`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ brightness }),
        });
        if (!response.ok) {
            throw new Error(`Failed to set brightness (${response.status}).`);
        }
    },
    async setAllBrightness(brightness) {
        const response = await fetch(`${defaultHostConfig.baseUrl}/monitors/brightness`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ brightness }),
        });
        if (!response.ok) {
            throw new Error(`Failed to set all brightness (${response.status}).`);
        }
    },
};
function getAllBrightnessValue() {
    const reachableMonitors = state.monitors.filter((monitor) => monitor.reachable);
    if (reachableMonitors.length === 0) {
        return 0;
    }
    const total = reachableMonitors.reduce((sum, monitor) => sum + getBrightnessPercent(monitor), 0);
    return Math.round(total / reachableMonitors.length);
}
function getBrightnessPercent(monitor) {
    if (monitor.max <= monitor.min) {
        return 0;
    }
    return Math.max(0, Math.min(100, Math.round(((monitor.brightness - monitor.min) / (monitor.max - monitor.min)) * 100)));
}
function render() {
    const allBrightness = getAllBrightnessValue();
    const hasReachableMonitors = state.monitors.some((monitor) => monitor.reachable);
    const allDisplaysMarkup = `
    <section class="monitor-card all-card ${hasReachableMonitors ? "" : "monitor-card--disabled"}">
      <div class="monitor-card__header">
        <div>
          <p class="eyebrow">batch</p>
          <h2>All displays</h2>
        </div>
        <span class="badge">${hasReachableMonitors ? "linked" : "unsupported"}</span>
      </div>
      <label>
        <span>Brightness: ${allBrightness}%</span>
        <input
          type="range"
          min="0"
          max="100"
          value="${allBrightness}"
          data-all-brightness="true"
          ${hasReachableMonitors ? "" : "disabled"}
        />
      </label>
    </section>
  `;
    const monitorsMarkup = state.monitors
        .map((monitor) => `
        <section class="monitor-card ${monitor.reachable ? "" : "monitor-card--disabled"}">
          <div class="monitor-card__header">
            <div>
              <p class="eyebrow">${monitor.backend}</p>
              <h2>${monitor.name}</h2>
            </div>
            <span class="badge">${monitor.reachable ? "ready" : "unsupported"}</span>
          </div>
          <label>
            <span>Brightness: ${monitor.brightness}</span>
            <input
              type="range"
              min="${monitor.min}"
              max="${monitor.max}"
              value="${monitor.brightness}"
              data-monitor-id="${monitor.id}"
              ${monitor.reachable ? "" : "disabled"}
            />
          </label>
        </section>
      `)
        .join("");
    app.className = isQuickPanel ? "app app--quick" : "app";
    app.innerHTML = isQuickPanel
        ? `
    <main class="quick-shell">
      <header class="quick-header">
        <strong>Monitor Control</strong>
        <button id="refresh-button" class="icon-button" title="Refresh" aria-label="Refresh">Refresh</button>
      </header>
      ${state.error ? `<p class="error">${state.error}</p>` : ""}
      ${state.loading
            ? `<p class="panel compact-panel">Connecting...</p>`
            : `<div class="quick-list">${hasReachableMonitors ? allDisplaysMarkup : ""}${monitorsMarkup || `<p class="panel compact-panel">No monitors discovered.</p>`}</div>`}
    </main>
  `
        : `
    <main class="shell">
      <header class="hero">
        <div>
          <p class="eyebrow">Cross-platform host client</p>
          <h1>Monitor Control</h1>
        </div>
        <button id="refresh-button" class="secondary">Refresh</button>
      </header>
      ${state.error ? `<p class="error">${state.error}</p>` : ""}
      ${state.loading
            ? `<p class="panel">Connecting to local monitor host...</p>`
            : `<div class="monitor-grid">${hasReachableMonitors ? allDisplaysMarkup : ""}${monitorsMarkup || `<p class="panel">No monitors discovered.</p>`}</div>`}
    </main>
  `;
    app.querySelector("#refresh-button")?.addEventListener("click", () => {
        void loadMonitors();
    });
    app.querySelectorAll("input[type='range']").forEach((input) => {
        input.addEventListener("change", async (event) => {
            const target = event.currentTarget;
            const isAllBrightness = target.dataset.allBrightness === "true";
            const monitorId = target.dataset.monitorId;
            if (!monitorId && !isAllBrightness) {
                return;
            }
            try {
                if (isAllBrightness) {
                    await api.setAllBrightness(Number(target.value));
                }
                else if (monitorId) {
                    await api.setBrightness(monitorId, Number(target.value));
                }
                target.closest("label")?.querySelector("span")?.replaceChildren(`Brightness: ${target.value}`);
                await loadMonitors();
            }
            catch (error) {
                state.error = error instanceof Error ? error.message : "Failed to update brightness.";
                render();
            }
        });
    });
}
async function loadMonitors() {
    state.loading = true;
    state.error = "";
    render();
    try {
        state.monitors = await api.getMonitors();
    }
    catch (error) {
        state.error = error instanceof Error ? error.message : "Unable to connect to monitor host.";
        state.monitors = [];
    }
    finally {
        state.loading = false;
        render();
    }
}
void loadMonitors();
