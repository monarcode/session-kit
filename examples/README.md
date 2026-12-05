# session-kit examples

Twelve small apps, one per supported setup and three written with Effect,
all signing in against
[DummyJSON's auth API](https://dummyjson.com/docs/auth). The nine web apps
with a router share the same pages: `/login`, prefilled with DummyJSON's
test user, and a protected `/` that shows the user, calls `auth/me` with the
access token, and signs out. The Expo app has the same sign-in screen, and
splits the protected part into a home screen and a `/profile` screen that
calls `auth/me`, so a deep link has somewhere to go. The two Effect UI apps
have one page: the same sign-in form while signed out, and the user's todos
once signed in.

| App                                                          | Setup                                             | User comes from |
| ------------------------------------------------------------ | ------------------------------------------------- | --------------- |
| [`tanstack-router`](./tanstack-router)                       | TanStack Router, file-based routes                | Login response  |
| [`tanstack-start-spa`](./tanstack-start-spa)                 | TanStack Start in SPA mode                        | Access token    |
| [`tanstack-start-spa-effetch`](./tanstack-start-spa-effetch) | TanStack Start in SPA mode, written with Effect   | Access token    |
| [`tanstack-start-ssr`](./tanstack-start-ssr)                 | TanStack Start with server rendering              | Login response  |
| [`react-router-declarative`](./react-router-declarative)     | React Router, `<BrowserRouter>`                   | Login response  |
| [`react-router-data`](./react-router-data)                   | React Router, `createBrowserRouter`               | Access token    |
| [`react-router-framework-spa`](./react-router-framework-spa) | React Router framework mode with `ssr: false`     | Login response  |
| [`react-router-framework-ssr`](./react-router-framework-ssr) | React Router framework mode with server rendering | Login response  |
| [`next-app`](./next-app)                                     | Next.js App Router with Proxy                     | Login response  |
| [`expo-router`](./expo-router)                               | Expo Router on iOS and Android (Expo SDK 58)      | Login response  |
| [`effect-ui-spa`](./effect-ui-spa)                           | Effect UI in a single-page app                    | Access token    |
| [`effect-ui-ssr`](./effect-ui-ssr)                           | Effect UI with server rendering                   | Access token    |

## Run one

From the repository root, build the package once, then start an app:

```sh
pnpm install
pnpm run build
pnpm --dir examples/tanstack-router run dev
```

The apps use the package from this repository, so rebuild it after changing
`src`. `pnpm run build:examples` builds the package and every app, which is
what CI checks.

The Expo app runs in Expo Go or a development build:

```sh
pnpm --dir examples/expo-router run start
```

Open a deep link with `sessionkit://profile` in a development build, or
`exp://<host>:8081/--/profile` in Expo Go. `pnpm --dir examples/expo-router
run ios` and `run android` build it natively. In CI it is only bundled, with
`expo export --platform ios --platform android`.

## What each app shows

- **`auth.ts`**: the DummyJSON client. Its refresh callback maps both 401 and
  403 to `null`, because DummyJSON answers 403 for an invalid refresh token.
  Tokens last one minute, so the early refresh runs after about 30 seconds.
  Requests omit `credentials: "include"`, which DummyJSON's own snippets use,
  because session-kit keeps tokens out of cookies.
- **Guards**: `requireSession`, `redirectIfSignedIn` and `SessionOutlet` for
  TanStack Router and Start. `SessionOutlet` alone in React Router's
  declarative mode. `requireSessionLoader`, `redirectIfSignedInLoader`,
  `SessionOutlet` and `useAuthRevalidation` in data and framework mode.
- **TanStack Start** sets `defaultSsr: false` in `src/start.ts`. Start's own
  server still renders requests in SPA mode, and the guards need the browser's
  saved session.
- **TanStack Start with Effect** is the SPA app written with Effect,
  [effetch](https://github.com/monarcode/effetch) and
  [effetch-query](https://github.com/monarcode/effetch-query), laid out as
  the guide is. `src/backend.ts` describes DummyJSON with Effect Schemas,
  `src/refresh.ts` refreshes through effetch, and `src/auth.ts` reads the
  user from the access token. `src/api.ts` is the API client, a service whose
  `sessionBearer` plugin sends the access token, and `src/runtime.ts`
  composes the app's layers into one runtime. `src/endpoints.ts` declares the sign-in mutation
  and the profile query, which `src/ui.tsx` uses with `useMutation` and
  `useQuery`, and the root route gives each session its own query cache. The
  hooks and the guards are the SPA app's. See
  [the guide](https://session-kit.monarcode.dev/docs/effect).
- **TanStack Start with server rendering** keeps the session in an encrypted
  `httpOnly` cookie with `createServerAuth` (`src/auth/server.ts`), signs in
  with DummyJSON from a server function, and refreshes in request middleware
  (`src/start.ts`). `createMirrorAuth` gives the routes and components a
  client, filled by `loadSession` on the server and `connectSession` in the
  browser. The browser signs out and gets the access token through the
  session route (`src/routes/api/session.ts`). `auth/me` is called both from
  a server function and, with `clientCredentials`, from the browser. Set
  `SESSION_SECRET` (32 or more random characters) to run `vite preview`;
  `vite dev` uses a development secret. The cookie is `Secure` outside
  `vite dev`, which Safari refuses over `http://localhost`: try
  `vite preview` in another browser. See
  [the guide](https://session-kit.monarcode.dev/docs/setups/tanstack-start).
- **Next.js** keeps the session the same way: Proxy refreshes it
  (`proxy.ts`), Server Components read it through `lib/auth/session.ts`, and
  a Server Function in `app/actions.ts` signs in. `useMirrorAuth` in
  `app/providers.tsx` gives Client Components the client and renders the
  page again when the session changes in the browser, so the pages'
  redirects run. The browser reads the session, signs out and gets the
  access token through the session route (`app/api/session/route.ts`).
  `SESSION_SECRET` and Safari work as for TanStack Start, with `next start`
  and `next dev`. See [the guide](https://session-kit.monarcode.dev/docs/setups/next).
- **React Router with server rendering** keeps the session the same way.
  The root route's `sessionMiddleware` gives each request a cookie jar and
  refreshes, the root loader reads the session, and the sign-in route's
  action signs in with a plain form that works before scripts load.
  `useMirrorAuth` in `app/root.tsx` gives the components the client and runs
  the loaders again when the session changes in the browser, so the
  protected route's `requireSession` guard redirects. The browser reads the
  session, signs out and gets the access token through the session route in
  `app/routes/auth.session.ts`. `SESSION_SECRET` and Safari work as for
  TanStack Start, with `pnpm start` (after `pnpm build`) and `react-router dev`. See
  [the guide](https://session-kit.monarcode.dev/docs/setups/react-router-ssr).
- **Expo Router** saves the session with `secureStorage()`. `SessionGate` in
  `app/_layout.tsx` holds the splash screen, shows `src/unavailable.tsx`
  after a failed refresh, and re-checks the session when the app returns to
  the foreground. `Stack.Protected` guards the screens, and
  `app/+native-intent.tsx` keeps a deep link for after the sign-in. The
  `expo-secure-store` config plugin keeps the session out of Android backups.
- **Effect UI** apps are written with Effect's `effect/ui`, and have no
  router. `src/owner.ts` makes the owner of the auth state with
  `createAuthOwner`, from the `SessionUser` Schema the client reads from the
  access token, and the root in `src/app.ts` places it. The components in
  `src/ui.ts` read it. The header shows who is signed in, the page shows the
  sign-in form while signed out, and the todos are a `Query` with the user's
  ID in its args and `dropPrevious`, turned off while signed out. The todos
  come from `auth/todos/user/{id}`, which needs the access token. Each app
  has its own `src/sign-in.ts`, the Command the form issues.
- **Effect UI in a single-page app** keeps the tokens in web storage, with
  the TanStack Start Effect app's `src/auth.ts`. `src/main.ts` mounts the
  client before it mounts the root, so the first frame shows who is signed
  in.
- **Effect UI with server rendering** keeps the session in an encrypted
  `httpOnly` cookie (`src/server/auth.ts`). Its server entry,
  `src/entry.server.ts`, adds routes to Effect's `HttpRouter` and gives each
  request a cookie jar with `requestJar`: the page, rendered with the
  request's session and todos, the session route, and `/api/sign-in`, which
  signs in with DummyJSON. The browser entry, `src/entry.client.ts`, starts
  the `createMirrorAuth` client from the session the page carries, and
  hydrates. The client signs in through `/api/sign-in`, and signs out and
  gets the access token through the session route. It runs with `vite dev`
  only, which uses a development secret unless `SESSION_SECRET` is set:
  without the plugin's `serverOutDir`, a build keeps no server to run.

Each app is self-contained, so it can be copied out on its own. That is why
the client-side web apps have the same `ui.tsx`, apart from where the hooks
come from, rather than sharing one. The
server-rendered apps have their own, since they sign in on the server, and so
does the TanStack Start app written with Effect, whose handlers run Effects.
The two Effect UI apps share their `src/ui.ts`. The apps differ in where the
user comes from on purpose, so both user sources appear: the login response,
validated by a schema, or the access token's claims, read with
`fromAccessToken`. DummyJSON supports both.

DummyJSON has no logout endpoint, so the apps do not pass `revoke`. Its refresh
tokens stay valid after rotation, so it cannot show the cross-tab rotation race
that session-kit's tests cover. CI never calls DummyJSON: builds don't run the apps,
and the build job blocks the host to make sure.
