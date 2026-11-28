import {
	requireSession,
	SessionOutlet,
} from "@monarcode/session-kit/tanstack-router";
import { createFileRoute } from "@tanstack/react-router";

import { Pending } from "../ui";

export const Route = createFileRoute("/_authenticated")({
	beforeLoad: ({ context, location }) =>
		requireSession(context.auth, { location }),
	component: () => <SessionOutlet pending={<Pending />} />,
});
