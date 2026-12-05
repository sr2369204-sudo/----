const React = require('react');
const Platform = { OS: 'android', select: (o) => (o.android !== undefined ? o.android : o.default) };
const StyleSheet = { create: (s) => s, flatten: (s) => s, absoluteFill: {}, hairlineWidth: 1 };
function host(name) { return function Host(props) { return React.createElement(name, props, props.children); }; }
module.exports = {
  Platform, StyleSheet,
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  Image: host('Image'), ScrollView: host('ScrollView'), Modal: host('Modal'),
  Animated: { View: host('Animated.View'), Text: host('Animated.Text'), Value: class { constructor(v){this.v=v;} setValue(v){this.v=v;} interpolate(){return this;} }, timing: () => ({ start: (cb) => cb && cb({ finished: true }) }), spring: () => ({ start: (cb) => cb && cb({ finished: true }) }) },
  Dimensions: { get: () => ({ width: 400, height: 800 }) },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  AppState: { addEventListener: () => ({ remove() {} }), currentState: 'active' },
};
