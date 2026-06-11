import { signIn } from "@/auth";

export default function SignInPage({
  searchParams,
}: {
  searchParams: { callbackUrl?: string; error?: string };
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-sm rounded-2xl border bg-background p-8 shadow-lg">
        {/* Logo & heading */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-primary text-primary-foreground text-xl font-bold">
            CM
          </div>
          <h1 className="text-2xl font-bold">Contracts CMS</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in with your corporate Microsoft account
          </p>
        </div>

        {/* Error state */}
        {searchParams.error && (
          <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            Authentication failed. Please try again or contact IT support.
          </div>
        )}

        {/* Azure AD SSO button */}
        <form
          action={async () => {
            "use server";
            await signIn("microsoft-entra-id", {
              redirectTo: searchParams.callbackUrl ?? "/",
            });
          }}
        >
          <button
            type="submit"
            className="flex w-full items-center justify-center gap-3 rounded-lg border bg-white px-4 py-3 text-sm font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-50 active:scale-[0.99]"
          >
            {/* Microsoft logo SVG */}
            <svg className="h-5 w-5 flex-shrink-0" viewBox="0 0 21 21" fill="none">
              <rect x="1" y="1" width="9" height="9" fill="#F25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
              <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
              <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
            </svg>
            Continue with Microsoft
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Access restricted to authorized corporate users.
          <br />
          Contact your IT administrator for access.
        </p>
      </div>
    </div>
  );
}
