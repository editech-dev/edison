// Asks the site to refresh the published repositories now (admin route), e.g. right after editing a
// README. The token comes from ADMIN_API_TOKEN in the environment and is never printed.
// Usage: bun run repos:refresh [--url <base>] [--prod]
//   default: http://localhost:3001 · a non-local URL requires --prod (production: only with Edison's OK)
const args = process.argv.slice(2);
const urlFlag = args.indexOf('--url');
const base = urlFlag >= 0 ? args[urlFlag + 1] : 'http://localhost:3001';
if (!base) {
  console.error('Falta la URL después de --url.');
  process.exit(1);
}

let target: URL;
try {
  target = new URL('/api/admin/refresh-repos', base);
} catch {
  console.error(`URL no válida: ${base}`);
  process.exit(1);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const isLocal = LOCAL_HOSTS.has(target.hostname) || target.hostname.endsWith('.localhost');
if (!isLocal && !args.includes('--prod')) {
  console.error(`${target.origin} no es local: para refrescar un entorno real añade --prod (solo con aprobación).`);
  process.exit(1);
}
if (!isLocal && target.protocol !== 'https:') {
  console.error('Un entorno real solo se llama por HTTPS (el token viaja en la cabecera).');
  process.exit(1);
}

const token = process.env.ADMIN_API_TOKEN;
if (!token) {
  console.error('ADMIN_API_TOKEN no está definida en el entorno.');
  process.exit(1);
}

const response = await fetch(target, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
if (response.status === 202) {
  console.log(`Refresco programado en ${target.origin}. El README nuevo se ve en la siguiente carga (unos segundos).`);
} else {
  console.error(`${target.origin} respondió ${response.status}${response.status === 401 ? ' (token no válido para ese entorno)' : ''}.`);
  process.exit(1);
}

export {};
