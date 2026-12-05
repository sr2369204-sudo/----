const React = require('react');
class WebView extends React.Component {
  constructor(props) { super(props); this.injected = []; globalThis.__webViews = globalThis.__webViews || []; globalThis.__webViews.push(this); }
  injectJavaScript(script) { this.injected.push(script); }
  render() { const { children, ...rest } = this.props; return React.createElement('WebView', rest, children); }
}
module.exports = { WebView, default: WebView };
