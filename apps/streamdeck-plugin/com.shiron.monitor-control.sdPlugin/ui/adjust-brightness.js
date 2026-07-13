const query = new URLSearchParams(window.location.search);
const port = query.get("port");
const uuid = query.get("uuid");
const registerEvent = query.get("registerEvent");
const actionInfo = query.get("actionInfo");
let initialActionInfo = actionInfo ? JSON.parse(actionInfo) : null;
const ACTION_UUID = "com.shiron.monitor-control.adjust-brightness";

let socket = null;
let propertyInspectorUuid = uuid ?? "";
let actionContext = initialActionInfo?.context ?? "";
let action = initialActionInfo?.action ?? ACTION_UUID;
let currentSettings = {
  baseUrl: initialActionInfo?.payload?.settings?.baseUrl ?? "http://127.0.0.1:45683",
  monitorId: initialActionInfo?.payload?.settings?.monitorId ?? "",
  monitorName: initialActionInfo?.payload?.settings?.monitorName ?? ""
};
let lastSavedSettings = null;
let lastSavedAt = 0;

const baseUrlInput = document.querySelector("#baseUrl");
const monitorSelect = document.querySelector("#monitorId");
const statusText = document.querySelector("#status");
const refreshButton = document.querySelector("#refresh");
const saveButton = document.querySelector("#save");

baseUrlInput.value = currentSettings.baseUrl;

window.connectElgatoStreamDeckSocket = (
  inPort,
  inPropertyInspectorUUID,
  inRegisterEvent,
  _inInfo,
  inActionInfo
) => {
  propertyInspectorUuid = inPropertyInspectorUUID;

  if (inActionInfo) {
    initialActionInfo = JSON.parse(inActionInfo);
    actionContext = initialActionInfo?.context ?? actionContext;
    action = initialActionInfo?.action ?? action ?? ACTION_UUID;
    currentSettings = {
      baseUrl: initialActionInfo?.payload?.settings?.baseUrl ?? currentSettings.baseUrl,
      monitorId: initialActionInfo?.payload?.settings?.monitorId ?? currentSettings.monitorId,
      monitorName: initialActionInfo?.payload?.settings?.monitorName ?? currentSettings.monitorName
    };
    baseUrlInput.value = currentSettings.baseUrl;
  }

  connectToStreamDeck(inPort, inPropertyInspectorUUID, inRegisterEvent);
};

if (port && uuid && registerEvent) {
  connectToStreamDeck(port, uuid, registerEvent);
}

void loadMonitors();

function connectToStreamDeck(inPort, inUUID, inRegisterEvent) {
  socket = new WebSocket(`ws://127.0.0.1:${inPort}`);

  socket.onopen = () => {
    socket.send(JSON.stringify({ event: inRegisterEvent, uuid: inUUID }));

    if (actionContext) {
      requestSettings();
    }

    void loadMonitors();
  };

  socket.onmessage = (event) => {
    const payload = JSON.parse(event.data);

    if (payload.event === "sendToPropertyInspector") {
      statusText.textContent = payload.payload?.saved ? "Saved by plugin." : "Plugin updated.";
      return;
    }

    if (payload.event !== "didReceiveSettings") {
      return;
    }

    const receivedSettings = {
      baseUrl: payload.payload.settings?.baseUrl ?? "http://127.0.0.1:45683",
      monitorId: payload.payload.settings?.monitorId ?? "",
      monitorName: payload.payload.settings?.monitorName ?? ""
    };
    const isStaleAfterSave =
      lastSavedSettings &&
      Date.now() - lastSavedAt < 1500 &&
      receivedSettings.monitorId !== lastSavedSettings.monitorId &&
      receivedSettings.monitorName !== lastSavedSettings.monitorName;

    if (isStaleAfterSave) {
      return;
    }

    currentSettings = receivedSettings;
    baseUrlInput.value = currentSettings.baseUrl;
    void loadMonitors();
  };
}

baseUrlInput.addEventListener("change", () => {
  currentSettings.baseUrl = baseUrlInput.value;
  void loadMonitors();
});

monitorSelect.addEventListener("change", () => {
  const selectedOption = monitorSelect.selectedOptions[0];
  currentSettings.monitorId = monitorSelect.value;
  currentSettings.monitorName = selectedOption?.dataset.monitorName ?? "";
});

refreshButton.addEventListener("click", () => {
  currentSettings.baseUrl = baseUrlInput.value;
  void loadMonitors();
});

saveButton.addEventListener("click", () => {
  if (!socket || socket.readyState !== WebSocket.OPEN || !propertyInspectorUuid || !actionContext) {
    statusText.textContent = "Stream Deck connection is not ready yet.";
    return;
  }

  const selectedOption = monitorSelect.selectedOptions[0];
  const settings = {
    baseUrl: baseUrlInput.value,
    monitorId: monitorSelect.value,
    monitorName: selectedOption?.dataset.monitorName ?? ""
  };

  socket.send(
    JSON.stringify({
      event: "setSettings",
      action,
      context: propertyInspectorUuid,
      payload: settings
    })
  );

  socket.send(
    JSON.stringify({
      event: "sendToPlugin",
      action,
      context: propertyInspectorUuid,
      payload: {
        ...settings,
        actionContext
      }
    })
  );

  currentSettings = settings;
  lastSavedSettings = settings;
  lastSavedAt = Date.now();
  statusText.textContent = "Saved.";

  setTimeout(() => {
    if (socket?.readyState === WebSocket.OPEN && actionContext) {
      requestSettings();
    }
  }, 300);
});

function requestSettings() {
  socket.send(
    JSON.stringify({
      event: "getSettings",
      action,
      context: propertyInspectorUuid
    })
  );
}

async function loadMonitors() {
  const baseUrl = baseUrlInput.value || "http://127.0.0.1:45683";
  statusText.textContent = "Loading monitors...";
  refreshButton.disabled = true;

  try {
    const response = await fetch(`${baseUrl}/monitors`);

    if (!response.ok) {
      throw new Error(`Host returned ${response.status}`);
    }

    const monitors = await response.json();
    renderMonitorOptions(monitors);
    statusText.textContent =
      monitors.length === 0
        ? "No monitors found."
        : `Loaded ${monitors.length} monitor${monitors.length === 1 ? "" : "s"}.`;
  } catch (error) {
    renderMonitorOptions([]);
    statusText.textContent = "Could not connect to the local host.";
  } finally {
    refreshButton.disabled = false;
  }
}

function renderMonitorOptions(monitors) {
  monitorSelect.innerHTML = "";
  const allOption = new Option("All displays", "");
  allOption.dataset.monitorName = "";
  monitorSelect.appendChild(allOption);

  for (const monitor of monitors) {
    const label = monitor.reachable
      ? `${monitor.name} (${monitor.brightness})`
      : `${monitor.name} (unsupported)`;
    const option = new Option(label, monitor.id);
    option.dataset.monitorName = monitor.name;
    monitorSelect.appendChild(option);
  }

  const hasSavedMonitor = monitors.some((monitor) => monitor.id === currentSettings.monitorId);
  const monitorWithSavedName = monitors.find((monitor) => monitor.name === currentSettings.monitorName);
  monitorSelect.value = hasSavedMonitor
    ? currentSettings.monitorId
    : monitorWithSavedName?.id ?? "";
}
