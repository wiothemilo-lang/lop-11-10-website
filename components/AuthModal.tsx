"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { useSignInWithGoogle } from "@convex-dev/auth/methods/google/react";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import { api } from "@/convex/_generated/api";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { validateLoginUsername } from "@/lib/security";
import { KeyRound, LoaderCircle, LogIn, UserPlus, X } from "lucide-react";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";

type AuthTab = "signin" | "signup";

interface AuthModalProps {
  initialTab?: AuthTab;
  close: () => void;
  onSuccess?: (message: string) => void;
}

function mapAuthError(err: { error: string; minimumLength?: number; maximumLength?: number; retryAfterMs?: number }): string {
  switch (err.error) {
    case "PASSWORD_TOO_SHORT":
      return `Mật khẩu cần tối thiểu ${err.minimumLength ?? 8} ký tự.`;
    case "PASSWORD_TOO_LONG":
      return `Mật khẩu tối đa ${err.maximumLength ?? 128} ký tự.`;
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Mật khẩu không được có khoảng trắng ở đầu hoặc cuối.";
    case "PASSWORD_TOO_COMMON":
      return "Mật khẩu này quá phổ biến. Hãy chọn mật khẩu mạnh hơn (ví dụ thêm chữ hoa hoặc số).";
    case "USERNAME_TOO_SHORT":
      return `Tên đăng nhập cần tối thiểu ${err.minimumLength ?? 3} ký tự.`;
    case "USERNAME_TOO_LONG":
      return `Tên đăng nhập tối đa ${err.maximumLength ?? 40} ký tự.`;
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return "Tên đăng nhập không được có khoảng trắng ở đầu hoặc cuối.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "Tên đăng nhập chỉ gồm chữ cái không dấu, số, dấu gạch dưới (_) hoặc dấu chấm (.).";
    case "USERNAME_TAKEN":
      return "Tên đăng nhập này đã có người dùng. Hãy chọn tên khác.";
    case "USER_NOT_FOUND":
    case "INVALID_CREDENTIALS":
      return "Tên đăng nhập hoặc mật khẩu chưa đúng.";
    case "RATE_LIMITED": {
      const secs = Math.max(1, Math.ceil((err.retryAfterMs ?? 60000) / 1000));
      return `Bạn thử quá nhiều lần. Vui lòng đợi ${secs} giây rồi thử lại.`;
    }
    default:
      return "Không thể xác thực lúc này. Bạn thử lại sau nhé.";
  }
}

export function AuthModal({ initialTab = "signin", close, onSuccess }: AuthModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const config = useQuery(api.forum.getAuthStatus, {});
  const updateProfile = useMutation(api.forum.updateProfile);
  const { signIn: signInGoogle } = useSignInWithGoogle(api.auth);
  const { signIn: signInPassword, pending: signingIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp: signUpPassword, pending: signingUp } = useSignUpWithUsernamePassword(api.auth);

  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [googlePending, setGooglePending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = signingIn || signingUp || googlePending;

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const check = validateLoginUsername(username.trim());
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (TURNSTILE_SITE_KEY) {
      if (!turnstileToken) {
        setError("Vui lòng hoàn tất xác minh Cloudflare trước khi tiếp tục.");
        return;
      }
      const verifyRes = await fetch("/api/turnstile/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: turnstileToken }),
      });
      if (!verifyRes.ok) {
        const data = (await verifyRes.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Xác minh Cloudflare thất bại. Hãy thử lại.");
        return;
      }
    }
    const trimmedUser = check.username;

    if (tab === "signin") {
      const result = await signInPassword({ username: trimmedUser, password });
      if (result.status === "complete") {
        onSuccess?.("Đăng nhập thành công.");
        close();
        return;
      }
      setError(mapAuthError(result.userError));
    } else {
      const result = await signUpPassword({ username: trimmedUser, password });
      if (result.status === "complete") {
        // Sync initial display name & check ADMIN_USERNAME immediately after sign-up
        try {
          await updateProfile({ name: displayName.trim() || trimmedUser });
        } catch {
          // Non-blocking: user is already signed in
        }
        onSuccess?.("Tạo tài khoản thành công! Bạn có thể gửi yêu cầu xác nhận thành viên lớp.");
        close();
        return;
      }
      setError(mapAuthError(result.userError));
    }
  }

  async function handleGoogle() {
    if (busy) return;
    setError(null);
    if (!config?.googleConfigured) {
      setError("Đăng nhập Google chưa được quản trị viên cấu hình. Bạn có thể đăng nhập bằng Tên đăng nhập & Mật khẩu ở trên.");
      return;
    }
    setGooglePending(true);
    try {
      const result = await signInGoogle();
      if (result.status === "redirect") return;
      setError("Không thể mở đăng nhập Google. Hãy thử lại.");
    } catch {
      setError("Không thể mở đăng nhập Google. Hãy thử lại.");
    } finally {
      setGooglePending(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="modal auth-modal"
      onCancel={busy ? e => e.preventDefault() : close}
      onClick={e => {
        if (!busy && e.target === e.currentTarget) close();
      }}
    >
      <header className="modal-heading">
        <h2>{tab === "signin" ? "Đăng nhập lớp 11/10" : "Tạo tài khoản mới"}</h2>
        <button type="button" className="icon-button" aria-label="Đóng" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </header>

      <div className="form-stack">
        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "signin"}
            className={tab === "signin" ? "is-active" : ""}
            onClick={() => {
              setTab("signin");
              setError(null);
            }}
          >
            <LogIn size={15} />
            <span>Đăng nhập</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "signup"}
            className={tab === "signup" ? "is-active" : ""}
            onClick={() => {
              setTab("signup");
              setError(null);
            }}
          >
            <UserPlus size={15} />
            <span>Đăng ký</span>
          </button>
        </div>

        <form onSubmit={handlePasswordSubmit} className="form-stack">
          <label htmlFor="auth-username">
            Tên đăng nhập
            <input
              id="auth-username"
              name="username"
              type="text"
              required
              minLength={3}
              maxLength={40}
              autoComplete="username"
              placeholder="vd: minh_anh_1110"
              value={username}
              disabled={busy}
              onChange={e => setUsername(e.target.value)}
            />
          </label>

          {tab === "signup" && (
            <label htmlFor="auth-displayname">
              Họ tên hiển thị trong lớp
              <input
                id="auth-displayname"
                name="displayName"
                type="text"
                maxLength={80}
                autoComplete="name"
                placeholder="vd: Nguyễn Minh Anh"
                value={displayName}
                disabled={busy}
                onChange={e => setDisplayName(e.target.value)}
              />
            </label>
          )}

          <label htmlFor="auth-password">
            Mật khẩu
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete={tab === "signin" ? "current-password" : "new-password"}
              placeholder={tab === "signup" ? "Tối thiểu 8 ký tự, nên có chữ & số" : "Nhập mật khẩu"}
              value={password}
              disabled={busy}
              onChange={e => setPassword(e.target.value)}
            />
          </label>

          {TURNSTILE_SITE_KEY && (
            <TurnstileWidget siteKey={TURNSTILE_SITE_KEY} onToken={setTurnstileToken} />
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <KeyRound size={16} />}
            <span>
              {busy
                ? "Đang xác thực…"
                : tab === "signin"
                  ? "Đăng nhập"
                  : "Tạo tài khoản"}
            </span>
          </button>
        </form>

        {config?.googleConfigured && (
          <>
            <div className="auth-divider">
              <span>hoặc</span>
            </div>
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={handleGoogle}
            >
              <span>Tiếp tục với Google</span>
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
