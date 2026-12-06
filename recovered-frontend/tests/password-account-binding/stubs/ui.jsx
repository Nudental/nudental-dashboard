import React from 'react';
export const Icon = () => null;
export const Breadcrumb = () => null;
export const Button = ({ children, iconName, iconPosition, variant, size, fullWidth, loading, ...props }) => <button type="button" {...props}>{children}</button>;
export const Input = React.forwardRef(({ label, description, error, ...props }, ref) => <input ref={ref} {...props} />);
export const Empty = () => null;
export const useHomeNavigation = () => () => {};
