"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { safeMediaUrl } from "@/lib/security";
import { LoaderCircle, PenLine, Search, ShieldCheck, UserMinus, Users, X } from "lucide-react";

type MeUser = NonNullable<FunctionReturnType<typeof api.forum.me>>;

interface MembersDirectoryProps {
  me: MeUser | null;
  notify: (msg: string) => void;
}

const formatErr = (e: unknown) =>
  e instanceof Error
    ? e.message.replace(/^[\s\S]*?Uncaught Error: /, "").split("\n")[0]
    : "Chưa cập nhật được. Bạn thử lại nhé.";

export function MembersDirectory({ me, notify }: MembersDirectoryProps) {
  const members = useQuery(api.forum.listMembers, {});
  const updateProfile = useMutation(api.forum.updateProfile);
  const revokeMembership = useMutation(api.forum.revokeMembership);

  const [query, setQuery] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const [name, setName] = useState(me?.name ?? "");
  const [nickname, setNickname] = useState(me?.nickname ?? "");
  const [classRole, setClassRole] = useState(me?.classRole ?? "");
  const [bio, setBio] = useState(me?.bio ?? "");
  const [busy, setBusy] = useState(false);

  const filtered = members?.filter(m =>
    `${m.name} ${m.nickname ?? ""} ${m.classRole ?? ""} ${m.bio ?? ""}`
      .toLocaleLowerCase("vi")
      .includes(query.toLocaleLowerCase("vi")),
  );

  function openEditor() {
    if (!me) return;
    setName(me.name);
    setNickname(me.nickname ?? "");
    setClassRole(me.classRole ?? "");
    setBio(me.bio ?? "");
    setEditingProfile(true);
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await updateProfile({
        name,
        nickname: nickname.trim() || undefined,
        classRole: classRole.trim() || undefined,
        bio: bio.trim() || undefined,
      });
      notify("Đã cập nhật hồ sơ của bạn.");
      setEditingProfile(false);
    } catch (err) {
      notify(formatErr(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="members-section">
      <div className="members-toolbar">
        <label className="search-box members-search">
          <Search size={16} />
          <input
            aria-label="Tìm thành viên lớp"
            placeholder="Tìm theo tên, biệt danh, tổ…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
        {me && (
          <button type="button" className="button button-outline" onClick={openEditor}>
            <PenLine size={15} />
            <span>Chỉnh sửa hồ sơ của mình</span>
          </button>
        )}
      </div>

      {editingProfile && me && (
        <form className="form-stack profile-editor-card" onSubmit={saveProfile}>
          <div className="profile-editor-head">
            <h3>Hồ sơ của bạn trong lớp</h3>
            <button
              type="button"
              className="icon-button"
              aria-label="Đóng chỉnh sửa hồ sơ"
              onClick={() => setEditingProfile(false)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="profile-editor-grid">
            <label>
              Họ và tên
              <input
                required
                maxLength={80}
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Nguyễn Minh Anh"
              />
            </label>
            <label>
              Biệt danh (không bắt buộc)
              <input
                maxLength={40}
                value={nickname}
                onChange={e => setNickname(e.target.value)}
                placeholder="vd: Mèo Béo"
              />
            </label>
            <label>
              Tổ / Vai trò trong lớp
              <input
                maxLength={60}
                value={classRole}
                onChange={e => setClassRole(e.target.value)}
                placeholder="vd: Tổ 2 · Bí thư chi đoàn"
              />
            </label>
          </div>
          <label>
            Câu châm ngôn hoặc đôi dòng giới thiệu
            <textarea
              rows={3}
              maxLength={240}
              value={bio}
              onChange={e => setBio(e.target.value)}
              placeholder="Một câu nói quen thuộc hoặc lời nhắn gửi cả lớp…"
            />
          </label>
          <div className="review-actions">
            <button type="submit" className="button button-primary" disabled={busy}>
              {busy && <LoaderCircle size={15} className="spin" />}
              <span>Lưu hồ sơ</span>
            </button>
            <button
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => setEditingProfile(false)}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {!filtered ? (
        <div className="loading-state">
          <LoaderCircle className="spin" size={22} />
          <span>Đang tải danh sách thành viên…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-illustration" aria-hidden="true">
            <Users size={28} strokeWidth={1.6} />
          </div>
          <h3>{query ? "Không tìm thấy thành viên khớp từ khóa" : "Chưa có thành viên nào trong sổ mặt"}</h3>
          <p>
            {query
              ? "Thử tìm bằng tên hoặc tổ khác nhé."
              : "Các bạn sau khi đăng nhập và được Admin xác nhận sẽ xuất hiện tại đây."}
          </p>
        </div>
      ) : (
        <div className="members-grid">
          {filtered.map(member => {
            const avatarUrl = safeMediaUrl(member.image);
            return (
              <article key={member._id} className="member-card">
                <div className="member-card-head">
                  <span className="member-avatar">
                    {avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={avatarUrl} alt={member.name} loading="lazy" />
                    ) : (
                      member.name.slice(0, 1)
                    )}
                  </span>
                  <div className="member-card-meta">
                    <strong>{member.name}</strong>
                    {member.nickname && <span className="member-nickname">“{member.nickname}”</span>}
                  </div>
                  {member.role === "admin" && (
                    <span className="member-role-pill is-admin" title="Quản trị viên">
                      <ShieldCheck size={13} />
                      <span>Quản trị</span>
                    </span>
                  )}
                </div>

                {member.classRole && <p className="member-class-role">{member.classRole}</p>}
                {member.bio && <p className="member-bio">{member.bio}</p>}

                {me?.role === "admin" && member.role === "member" && (
                  <div className="member-card-actions">
                    <button
                      type="button"
                      className="text-button is-danger"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `Thu hồi quyền thành viên của ${member.name}? Người này sẽ trở thành khách và không đăng bài được nữa.`,
                          )
                        ) {
                          return;
                        }
                        setBusy(true);
                        try {
                          await revokeMembership({ userId: member._id });
                          notify(`Đã thu hồi quyền thành viên của ${member.name}.`);
                        } catch (err) {
                          notify(formatErr(err));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <UserMinus size={14} />
                      <span>Thu hồi quyền</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
