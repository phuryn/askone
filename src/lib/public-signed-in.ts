/** A hint for public links. Member routes verify the session themselves. */
export function hasClerkClientCookie(cookies: string): boolean {
  return cookies.split(";").some(cookie => {
    const value = cookie.trim().match(/^__client_uat(?:_[^=\s;]+)?=(.*)$/)?.[1];
    return !!value && value !== "0";
  });
}
