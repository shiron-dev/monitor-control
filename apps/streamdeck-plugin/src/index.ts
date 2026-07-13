import { AdjustBrightnessAction } from "./actions/adjust-brightness";

declare const process: {
  argv: string[];
  exitCode?: number;
};

type StreamDeckEvent =
  | "willAppear"
  | "didReceiveSettings"
  | "keyUp"
  | "dialDown"
  | "dialRotate"
  | "dialUp"
  | "sendToPlugin";

type EventEnvelope = {
  event: StreamDeckEvent;
  context: string;
  payload: {
    settings?: {
      baseUrl?: string;
      monitorId?: string;
    };
    ticks?: number;
    [key: string]: unknown;
  };
  action?: string;
};

const action = new AdjustBrightnessAction();

const args = parseArgs(process.argv.slice(2));

if (!args.port || !args.pluginUUID || !args.registerEvent) {
  console.error("Missing Stream Deck registration arguments.", args);
  process.exitCode = 1;
} else {
  connectToStreamDeck(args.port, args.pluginUUID, args.registerEvent);
}

function connectToStreamDeck(port: string, pluginUUID: string, registerEvent: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  action.attachSocket(socket);

  socket.addEventListener("open", () => {
    console.log("Connected to Stream Deck.");
    socket.send(JSON.stringify({ event: registerEvent, uuid: pluginUUID }));
  });

  socket.addEventListener("message", (messageEvent) => {
    void handleMessage(messageEvent.data);
  });

  socket.addEventListener("close", () => {
    console.log("Disconnected from Stream Deck.");
  });

  socket.addEventListener("error", (error) => {
    console.error("Stream Deck socket error.", error);
  });
}

async function handleMessage(data: unknown) {
  const payload = JSON.parse(String(data)) as EventEnvelope;
  console.log("Stream Deck event", payload.event, payload.context, payload.action ?? "");

  switch (payload.event) {
    case "willAppear":
      await action.handleWillAppear(payload.context, payload.payload.settings);
      break;
    case "didReceiveSettings":
      await action.handleDidReceiveSettings(payload.context, payload.payload.settings);
      break;
    case "keyUp":
      await action.handleKeyUp(payload.context, payload.payload.settings);
      break;
    case "dialDown":
      await action.handleDialDown(payload.context, payload.payload.settings);
      break;
    case "dialRotate":
      await action.handleDialRotate(payload.context, Number(payload.payload.ticks ?? 0), payload.payload.settings);
      break;
    case "dialUp":
      await action.handleDialUp(payload.context, payload.payload.settings);
      break;
    case "sendToPlugin":
      console.log("Received settings from PI", JSON.stringify(payload.payload));
      await action.handleInspectorSettings(getActionContext(payload), {
        baseUrl: typeof payload.payload.baseUrl === "string" ? payload.payload.baseUrl : undefined,
        monitorId: typeof payload.payload.monitorId === "string" ? payload.payload.monitorId : undefined,
        monitorName: typeof payload.payload.monitorName === "string" ? payload.payload.monitorName : undefined,
      });
      break;
    default:
      break;
  }
}

function getActionContext(payload: EventEnvelope) {
  return typeof payload.payload.actionContext === "string" ? payload.payload.actionContext : payload.context;
}

function parseArgs(argv: string[]) {
  const args: Record<string, string> = {};

  for (let index = 0; index < argv.length; index++) {
    const key = argv[index];

    if (!key.startsWith("-")) {
      continue;
    }

    args[key.replace(/^-+/, "")] = argv[index + 1] ?? "";
    index++;
  }

  return args;
}
