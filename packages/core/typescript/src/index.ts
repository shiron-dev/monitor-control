export type MonitorSummary = {
  id: string;
  name: string;
  backend: string;
  brightness: number;
  min: number;
  max: number;
  reachable: boolean;
};

export type SetBrightnessRequest = {
  brightness: number;
};

export type HealthResponse = {
  status: string;
  platform: string;
  timestamp: string;
};

export type HostConfig = {
  baseUrl: string;
  defaultMonitorId?: string | null;
};

export const defaultHostConfig: HostConfig = {
  baseUrl: "http://127.0.0.1:45683",
  defaultMonitorId: null,
};
