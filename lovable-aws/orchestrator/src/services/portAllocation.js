import getPort from 'get-port';
import { portNumbers } from 'get-port';

export async function allocatePort() {
  const port = await getPort({port: portNumbers(3000, 3100)});
  return port;
}

export async function allocatePortInRange(minPort, maxPort) {
  const port = await getPort({port: portNumbers(minPort, maxPort)});
  return port;
}

