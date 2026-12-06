import React from 'react';
const Icon = () => React.createElement('span');
export default new Proxy({}, { get: () => Icon });
export const icons = new Proxy({}, { get: () => Icon });
