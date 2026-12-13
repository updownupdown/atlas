import { Component, type ReactNode } from 'react';
import { Icon } from './Icon';

/** If a screen fails, show a way back instead of a blank page. */
export class CrashGuard extends Component<{ children: ReactNode; onBack: () => void }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error) {
    console.error(err);
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="crash">
        <Icon name="compass" />
        <h2>That didn't load</h2>
        <p>Something went wrong on this screen. Your progress is safe.</p>
        <button className="btn" onClick={() => { this.setState({ err: null }); this.props.onBack(); }}>Back to Play</button>
      </div>
    );
  }
}
