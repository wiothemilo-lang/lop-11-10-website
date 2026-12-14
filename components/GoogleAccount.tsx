"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConvexAuth } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useOauth } from "@convex-dev/auth/methods/google/react";
import { AuthModal } from "@/components/AuthModal";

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

export function GoogleAccount({
  name,
  onNotify,
}: {
  name?: string;
  image?: string;
  onNotify?: (msg: string) => void;
}) {
  const router = useRouter();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { flowError } = useOauth();
  const { signOut } = useAuthActions();

  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [dismissedFlowError, setDismissedFlowError] = useState<typeof flowError>(null);

  const visibleOauthError =
    flowError && flowError !== dismissedFlowError ? getOauthErrorMessage(flowError) : null;
  const activeError = error ?? visibleOauthError;
  const displayName = name?.trim() || "Tài khoản";

  const handleSignOut = async () => {
    setSigningOut(true);
    setError(null);
    setDismissedFlowError(flowError);
    try {
      await signOut();
      router.replace("/");
      router.refresh();
    } catch {
      setError("Chưa thể đăng xuất. Hãy thử lại.");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="account-control">
      {isAuthenticated ? (
        <button
          type="button"
          className="button button-quiet"
          disabled={signingOut}
          aria-busy={signingOut}
          aria-label={`Đăng xuất khỏi tài khoản ${displayName}`}
          title={displayName}
          onClick={handleSignOut}
        >
          {signingOut ? "Đang đăng xuất…" : `${displayName} · Đăng xuất`}
        </button>
      ) : (
        <button
          type="button"
          className="button button-primary"
          disabled={isLoading}
          aria-busy={isLoading}
          onClick={() => {
            setError(null);
            setDismissedFlowError(flowError);
            setModalOpen(true);
          }}
        >
          {isLoading ? "Đang kết nối…" : "Đăng nhập"}
        </button>
      )}
      {activeError && (
        <p role="alert" aria-live="assertive" className="account-error">
          {activeError}
        </p>
      )}
      {modalOpen && (
        <AuthModal
          close={() => setModalOpen(false)}
          onSuccess={msg => {
            onNotify?.(msg);
          }}
        />
      )}
    </div>
  );
}
