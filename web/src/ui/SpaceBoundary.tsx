// A crash in the 3D space shows its message and resets when the workspace changes, so the menus above stay usable.
import { Component, type ReactNode } from "react";

export class SpaceBoundary extends Component<{ at: string; children: ReactNode }, { error: string | null; at: string }> {
  override state = { error: null as string | null, at: this.props.at };

  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }

  static getDerivedStateFromProps(props: { at: string }, state: { error: string | null; at: string }) {
    return props.at === state.at ? null : { error: null, at: props.at };
  }

  override render() {
    return this.state.error ? <div className="splash">Error: {this.state.error}</div> : this.props.children;
  }
}
