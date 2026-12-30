import type { ReactNode } from "react";
import { PwaErrorBoundary } from "@qozara/pwa-kit/shell";
import { withTranslation, type WithTranslation } from "react-i18next";
import { setAuthToken } from "@/lib/tokenStore";

interface Props extends WithTranslation {
  children: ReactNode;
}

function QuozenErrorBoundary({ children, t }: Props) {
  return (
    <PwaErrorBoundary
      isAuthError={(err) => {
        const msg = String(err?.message || "").toLowerCase();
        return (
          /\b401\b/.test(msg) ||
          msg.includes("unauthorized") ||
          msg.includes("session expired") ||
          msg.includes("access token") ||
          msg.includes("invalid token") ||
          msg.includes("token expired")
        );
      }}
      onAuthErrorReset={() => {
        setAuthToken(null);
        localStorage.removeItem("quozen_user_profile");
        window.location.href = "/login";
      }}
      onError={(error, info) => {
        console.error("Uncaught error:", error, info);
      }}
      labels={{
        title: t("errorBoundary.title"),
        description: t("errorBoundary.defaultMessage"),
        reloadButton: t("errorBoundary.reload"),
      }}
    >
      {children}
    </PwaErrorBoundary>
  );
}

export { QuozenErrorBoundary as ErrorBoundary };
export default withTranslation()(QuozenErrorBoundary);
