"use client";
import { useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useOauth, useSignInWithGoogle } from "@convex-dev/auth/methods/google/react";
import { api } from "@/convex/_generated/api";

export function GoogleAccount({ name }: { name?: string; image?: string }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const config = useQuery(api.forum.getAuthStatus, {});
  const { signIn } = useSignInWithGoogle(api.auth);
  const { flowError } = useOauth();
  const { signOut } = useAuthActions();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const oauthError = flowError ? (() => {
    switch (flowError.error) {
      case "ACCESS_DENIED": return "Bạn đã hủy đăng nhập Google.";
      case "EXPIRED": return "Phiên đăng nhập đã hết hạn. Hãy thử lại.";
      case "INVALID_FLOW": return "Không thể hoàn tất phiên đăng nhập này. Hãy thử lại.";
      case "OTHER_ERROR": return "Đăng nhập gặp lỗi. Hãy thử lại sau.";
      default: flowError satisfies never; return "Không thể đăng nhập.";
    }
  })() : null;
  return <div className="account-control">
    {isAuthenticated ? <button className="button button-quiet" disabled={pending} onClick={async () => {
      setPending(true); setError(null);
      try { await signOut(); window.location.assign("/"); } catch { setError("Chưa thể đăng xuất. Hãy thử lại."); setPending(false); }
    }}>{pending ? "Đang đăng xuất…" : `${name ?? "Tài khoản"} · Đăng xuất`}</button> : <button className="button button-primary" disabled={isLoading || pending} onClick={async () => {
      setError(null);
      if (!config?.googleConfigured) { setError("Bản thử chưa được cấu hình đăng nhập Google. Quản trị viên cần kết nối Google OAuth."); return; }
      setPending(true);
      try {
      const result = await signIn();
      if (result.status === "redirect") return;
      switch (result.userError.error) {
        case "OTHER_ERROR": setError("Không thể mở đăng nhập Google. Hãy thử lại."); break;
        default: result.userError.error satisfies never; setError("Không thể đăng nhập.");
      }
      } catch { setError("Không thể mở đăng nhập Google. Hãy thử lại."); }
      setPending(false);
    }}>{isLoading ? "Đang kết nối…" : pending ? "Đang đăng nhập…" : "Đăng nhập Google"}</button>}
    {(error || oauthError) && <p role="alert" className="account-error">{error || oauthError}</p>}
  </div>;
}
