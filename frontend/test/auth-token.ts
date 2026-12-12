// Unsigned fixture for the browser's expiry checks. Never sent to a real API.
export function testToken(seconds = 3600, label = "test") {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `fixture.${payload}.${label}`;
}
