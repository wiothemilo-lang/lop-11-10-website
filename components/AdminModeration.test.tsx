// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { getFunctionName, type FunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import { AdminModeration } from "./AdminModeration";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { listPosts, reviewPost } = vi.hoisted(() => ({
  listPosts: vi.fn(),
  reviewPost: vi.fn(),
}));

vi.mock("convex/react", () => ({
  usePaginatedQuery: listPosts,
  useMutation: () => reviewPost,
  useQuery: (reference: FunctionReference<"query">) => getFunctionName(reference) === "forum:listPostModeration"
    ? [{ _id: "decision", _creationTime: 1, title: "Album tuần trước", decision: "approved", reviewer: "Admin" }]
    : [],
}));

it("filters the queue, approves the displayed revision, and opens decision history", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  listPosts.mockReturnValue({
    status: "Exhausted",
    results: [{
      _id: "post", _creationTime: 1, revision: 4, status: "pending", kind: "album",
      title: "Ảnh lớp", body: "Ảnh chụp ở sân trường", authorName: "Minh Anh", media: [],
    }],
  });
  reviewPost.mockResolvedValue(null);

  const clickButton = (label: string) => {
    const button = [...container.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
    expect(button).toBeDefined();
    button?.click();
  };
  try {
    act(() => root.render(<AdminModeration notify={vi.fn()} settings={null} />));
    expect(container.textContent).toContain("Ảnh chụp ở sân trường");
    const kind = container.querySelectorAll("select")[1];
    act(() => {
      kind.value = "album";
      kind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(listPosts).toHaveBeenLastCalledWith(expect.anything(), { status: "pending", kind: "album" }, { initialNumItems: 12 });

    await act(async () => clickButton("Duyệt và công khai"));
    expect(reviewPost).toHaveBeenCalledWith({ postId: "post", approve: true, expectedRevision: 4, reason: "" });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Đã duyệt và công khai bài viết.");

    act(() => clickButton("Lịch sử"));
    expect(container.textContent).toContain("Album tuần trước");
    expect(container.textContent).not.toContain("Duyệt và công khai");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
