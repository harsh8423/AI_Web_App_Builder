import getPort from 'get-port';
import { portNumbers } from 'get-port';
export async function allocatePort() {
  const port = await getPort({ port: portNumbers(3000, 3100) });
  console.log(port);
}

allocatePort();