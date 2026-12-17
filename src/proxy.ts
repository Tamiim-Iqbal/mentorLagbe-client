import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getSessionCookie } from "better-auth/cookies";

const roleRoutes: Record<string, string> = {
    mentor: "/dashboard/mentor",
    student: "/dashboard/student",
    admin: "/dashboard/admin",
};

// Routes accessible to all authenticated users
const commonRoutes = [
    "/dashboard/update-profile",
];

export default async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;

    try {
        // Verify Better Auth session
        // Retry once: a cold start / slow Mongo shouldn't kick the user out
        let session = null;
        try {
            session = await auth.api.getSession({ headers: request.headers });
        } catch {
            session = await auth.api.getSession({ headers: request.headers });
        }

        // Redirect unauthenticated users
        if (!session) {
            const signInUrl = new URL("/signin", request.url);

            signInUrl.searchParams.set(
                "callbackUrl",
                pathname + request.nextUrl.search
            );

            return NextResponse.redirect(signInUrl);
        }

        // Get authenticated user's role
        const userRole = (
            session.user as typeof session.user & {
                userRole?: string;
            }
        ).userRole;

        const allowedRoute = roleRoutes[userRole || ""];

        // Redirect users with an invalid role
        if (!allowedRoute) {
            return NextResponse.redirect(new URL("/", request.url));
        }

        // Allow common dashboard routes for all roles
        const isCommonRoute = commonRoutes.some(
            (route) =>
                pathname === route ||
                pathname.startsWith(`${route}/`)
        );

        if (isCommonRoute) {
            return NextResponse.next();
        }

        // Allow only the user's own dashboard section
        const hasRoleAccess =
            pathname === allowedRoute ||
            pathname.startsWith(`${allowedRoute}/`);

        if (!hasRoleAccess) {
            return NextResponse.redirect(
                new URL(allowedRoute, request.url)
            );
        }

        return NextResponse.next();

    } catch (error) {
        console.error("Proxy authentication error:", error);

        // Infra error (DB timeout etc.) != logged out.
        // If a session cookie exists, let the request through; the API
        // server still verifies the JWT on every data call.
        if (getSessionCookie(request)) {
            return NextResponse.next();
        }

        return NextResponse.redirect(
            new URL("/signin", request.url)
        );
    }
}

export const config = {
    matcher: ["/dashboard/:path*"],
};