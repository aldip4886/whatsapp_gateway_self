import type { RequestAuthenticator } from "../../api/v1/router.js";
import type { AuthorizationContext } from "./rbac.js";

export type RequestAuthenticatorChainOptions = {
  session: RequestAuthenticator;
  apiKey: RequestAuthenticator;
};

export class RequestAuthenticatorChain implements RequestAuthenticator {
  constructor(private readonly options: RequestAuthenticatorChainOptions) {}

  authenticate(request: Request): Promise<AuthorizationContext> {
    return hasSessionCookie(request.headers.get("cookie"))
      ? this.options.session.authenticate(request)
      : this.options.apiKey.authenticate(request);
  }
}

function hasSessionCookie(cookie: string | null): boolean {
  return cookie?.split(";").some((value) => value.trim().startsWith("wgw_session=")) ?? false;
}
