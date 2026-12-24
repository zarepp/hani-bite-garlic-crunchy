import postgres from 'postgres';

let client;
let connectionString;

export function getDatabase(url) {
  if (!client || connectionString !== url) {
    connectionString = url;
    client = postgres(url, { max: 1, idle_timeout: 20, connect_timeout: 10 });
  }
  return client;
}
