"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useOauth, useSignInWithGoogle } from "@convex-dev/auth/methods/google/react";
import { api } from "@/convex/_generated/api";

function getOauthErrorMessage(
  flowError: ReturnType<typeof useOauth>["flowError"],
): string | null {
  if (!flowError) return null;
  switch (flowError.error) {
    case "ACCESS_DENIED":
      return "Bạn đã hủy đăng nhập Google.";
    case "EXPIRED":
      return "Phiên đăng nhập đã hết hạn. Hãy thử lại.";
    case "INVALID_FLOW":
      return "Không thể hoàn tất phiên đăng nhập này. Hãy thử lại.";
    case "OTHER_ERROR":
      return "Đăng nhập gặp lỗi. Hãy thử lại sau.";
    default:
      flowError satisfies never;
      return "Không thể đăng nhập.";
  }
}

export function GoogleAccount({ name }: { name?: string; image?: string }) {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const config = useQuery(api.forum.getAuthStatus, {});
  const { signIn } = useSignInWithGoogle(api.auth);
  const { flowError } = useOauth();
  const { signOut } = useAuthActions();

  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"signin" | "signout" | null>(null);
  const [dismissedFlowError, setDismissedFlowError] = useState<typeof flowError>(null);

  const visibleOauthError =
    flowError && flowError !== dismissedFlowError ? getOauthErrorMessage(flowError) : null;
  const activeError = error ?? visibleOauthError;
  const displayName = name?.trim() || "Tài khoản";
  const isBusy = pendingAction !== null;

  const handleSignOut = async () => {
    setPendingAction("signout");
    setError(null);
    setDismissedFlowError(flowError);
    try {
      await signOut();
      router.replace("/");
      router.refresh();
    } catch {
      setError("Chưa thể đăng xuất. Hãy thử lại.");
    } finally {
      setPendingAction(null);
    }
  };

  const handleSignIn = async () => {
    setError(null);
    setDismissedFlowError(flowError);
    if (config === undefined) {
      setError("Đang kiểm tra kết nối đăng nhập. Vui lòng thử lại sau giây lát.");
      return;
    }
    if (!config.googleConfigured) {
      setError(
        "Chưa cấu hình đăng nhập Google. Quản trị viên cần kết nối Google OAuth trước khi sử dụng.",
      );
      return;
    }
    setPendingAction("signin");
    try {
      const result = await signIn();
      if (result.status === "redirect") return;
      switch (result.userError.error) {
        case "OTHER_ERROR":
          setError("Không thể mở đăng nhập Google. Hãy thử lại.");
          break;
        default:
          result.userError.error satisfies never;
          setError("Không thể đăng nhập.");
      }
    } catch {
      setError("Không thể mở đăng nhập Google. Hãy thử lại.");
    }
    setPendingAction(null);
  };

  return (
    <div className="account-control">
      {isAuthenticated ? (
        <button
          type="button"
          className="button button-quiet"
          disabled={isBusy}
          aria-busy={pendingAction === "signout"}
          aria-label={`Đăng xuất khỏi tài khoản ${displayName}`}
          title={displayName}
          onClick={handleSignOut}
        >
          {pendingAction === "signout" ? "Đang đăng xuất…" : `${displayName} · Đăng xuất`}
        </button>
      ) : (
        <button
          type="button"
          className="button button-primary"
          disabled={isLoading || isBusy}
          aria-busy={isLoading || pendingAction === "signin"}
          onClick={handleSignIn}
        >
          {isLoading
            ? "Đang kết nối…"
            : pendingAction === "signin"
              ? "Đang chuyển hướng…"
              : "Đăng nhập Google"}
        </button>
      )}
      {activeError && (
        <p role="alert" aria-live="assertive" className="account-error">
          {activeError}
        </p>
      )}
    </div>
  );
}
