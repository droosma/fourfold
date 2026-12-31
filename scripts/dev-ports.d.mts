export interface Ports {
  web: number;
  server: number;
  built: number;
}
export function devPorts(): Ports;
export function e2ePorts(): Promise<Ports>;
