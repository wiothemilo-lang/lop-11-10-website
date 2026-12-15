"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

interface SectionBoundaryProps {
  /** Name of the block, shown in the fallback and in the console log. */
  name: string;
  children: ReactNode;
}

interface SectionBoundaryState {
  hasError: boolean;
}

/**
 * Catches render errors in one block of the page so the rest of the page keeps
 * working. Without this, a single throwing component unmounts the whole tree.
 */
export class SectionBoundary extends Component<SectionBoundaryProps, SectionBoundaryState> {
  state: SectionBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SectionBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[SectionBoundary: ${this.props.name}]`, error, info.componentStack);
  }

  private retry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="section-error" role="alert">
          <h3>Phần “{this.props.name}” đang gặp lỗi.</h3>
          <p>Các phần khác vẫn dùng được. Bạn thử lại, hoặc tải lại trang nhé.</p>
          <button type="button" className="button button-outline" onClick={this.retry}>
            Thử lại
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
