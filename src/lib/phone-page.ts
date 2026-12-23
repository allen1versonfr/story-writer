/** What a phone sees until it has entered the code. The message is always one of ours, never something typed. */
export const phonePage = (error: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Story Writer</title>
<style>
  body { margin: 0; padding: 3rem 1.5rem; background: #1a1613; color: #ece2d3; font: 1rem/1.5 system-ui, sans-serif; }
  form { display: grid; gap: 1rem; max-width: 22rem; margin: 0 auto; }
  h1 { margin: 0; font: italic 500 1.7rem/1.2 Georgia, serif; }
  label { display: grid; gap: 0.35rem; font-weight: 600; }
  p { margin: 0; color: #f2a08e; }
  input, button { min-height: 48px; padding: 0.5rem 0.75rem; border-radius: 4px; font: inherit; }
  input { border: 1px solid #75685a; background: #14110e; color: #ece2d3; }
  button { border: 0; background: #e5a955; color: #14110e; font-weight: 600; }
  :focus-visible { outline: 2px solid #e5a955; outline-offset: 2px; }
</style>
<form method="post" action="/link">
  <h1>Story Writer</h1>
  <label>Your code<input name="code" type="password" autocomplete="current-password" required autofocus></label>
  ${error && `<p role="alert">${error}</p>`}
  <button>Open Story Writer</button>
</form>
</html>`;
