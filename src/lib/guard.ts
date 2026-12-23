export const isLocalHost = (request: Request) =>
  /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.get("host") ?? "");

/** Requests can cost money or change data, so refuse any that another website makes through the browser. */
export const fromThisApp = (request: Request) =>
  isLocalHost(request) && request.headers.get("origin") === `http://${request.headers.get("host")}`;
