// Test-only: records the props the page passes to its trend chart.
import React from 'react';
export default (props) => { globalThis.__fin.chart = props; return React.createElement('div', { 'data-stub': 'chart' }); };
