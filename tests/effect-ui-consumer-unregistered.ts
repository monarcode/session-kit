// `./effect-ui` with no client registered: any Effect Schema types the owner.
import * as Schema from "effect/Schema";

import { createAuthOwner, type AuthOwner } from "../dist/effect-ui/index.js";

const User = Schema.Struct({ id: Schema.Number });
export const AppAuth: AuthOwner<{ readonly id: number }> = createAuthOwner({
	user: User,
});

// A Schema that needs a service to decode can't travel in the page.
declare class Directory {
	private readonly brand: unknown;
}
declare const NeedsService: Schema.Codec<string, string, Directory>;
// @ts-expect-error The user Schema must need no services.
createAuthOwner({ user: NeedsService });
