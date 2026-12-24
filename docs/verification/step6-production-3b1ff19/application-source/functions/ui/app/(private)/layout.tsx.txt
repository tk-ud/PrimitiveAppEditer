import type { ReactNode } from 'react';
import '../../application/globals.css';
import { Shell } from '../../application/shell';

export default function PrivateLayout({ children }: { children: ReactNode }) {
	return <Shell>{children}</Shell>;
}
