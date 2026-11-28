# Security policy

## Supported versions

Security fixes ship in 0.1.x releases. Prereleases of 0.1.0 (alphas and
release candidates) don't get fixes: upgrade to 0.1.0 or later.

## Reporting a vulnerability

Please don't open a public issue for a vulnerability. Report it privately
on GitHub instead: open the repository's **Security** tab and choose
[**Report a vulnerability**](https://github.com/monarcode/session-kit/security/advisories/new).

Include what an attacker can do, the steps or code that show it, and the
Session kit version, setup and runtime you used. The report stays private
between you and the maintainer until a fix is released.

A confirmed vulnerability is fixed in a 0.1.x release. The fix is announced
in a GitHub security advisory and in the
[changelog](https://github.com/monarcode/session-kit/blob/main/CHANGELOG.md),
with credit to you unless you'd rather not have it.

Session kit stores the tokens your backend issues and manages the session
around them. It doesn't sign users in, so a flaw in your backend's sign-in
or token checks belongs with that backend.
