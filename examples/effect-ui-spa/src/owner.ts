import { createAuthOwner } from "@monarcode/session-kit/effect-ui";

import { SessionUser } from "./backend";

/**
 * The owner of the auth state: a headless component that the root places
 * once. Components below it name it in `reads` to know who is signed in,
 * and render again when that changes. It takes the same Schema as the
 * client.
 */
export const AppAuth = createAuthOwner({ user: SessionUser });
