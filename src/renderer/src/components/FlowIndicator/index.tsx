/**
 * The two halves of this arrow are the two directions of one link: the top half
 * leaves the provider (a source is being shared), the bottom half comes back
 * from a viewer (someone is watching). Each half lights up on its own, so a
 * half-lit arrow already says which side of the connection is still missing.
 *
 * `hasViewer` covers both stages of a viewer: approved and waiting for a source
 * pick (no slot occupied yet) as well as actually receiving the stream.
 */
interface FlowIndicatorProps {
	hasSource: boolean;
	hasViewer: boolean;
}

const GRAY = '#C3CAD2';
const AMBER = '#E8A33D';
const GREEN = '#15B371';

import type { CSSProperties, ReactElement } from 'react';

function FlowIndicator({
	hasSource,
	hasViewer,
}: FlowIndicatorProps): ReactElement {
	const isLinked = hasSource && hasViewer;
	const outboundColor = isLinked ? GREEN : hasSource ? AMBER : GRAY;
	const inboundColor = isLinked ? GREEN : hasViewer ? AMBER : GRAY;
	// the state flips on connect / source pick, and a hard colour jump reads as a
	// glitch, so both halves fade into their new colour instead
	const strokeStyle = (color: string): CSSProperties => ({
		stroke: color,
		transition: 'stroke 260ms ease',
	});

	return (
		<div
			style={{
				flex: '0 0 auto',
				display: 'flex',
				alignItems: 'center',
				justifyContent: 'center',
				alignSelf: 'center',
				padding: '0 4px',
			}}
			title={`${hasSource ? '共享源已选择' : '未选择共享源'} / ${
				hasViewer ? '已有观看端' : '暂无观看端'
			}`}
		>
			<svg
				width="64"
				height="84"
				viewBox="0 0 64 84"
				role="img"
				aria-label="stream direction"
			>
				{/* outbound: provider -> viewer, drawn from left to right */}
				<path
					d="M6 26 H46"
					style={strokeStyle(outboundColor)}
					strokeWidth="3"
					strokeLinecap="round"
					fill="none"
				/>
				<path
					d="M40 17 L50 26 L40 35"
					style={strokeStyle(outboundColor)}
					strokeWidth="3"
					strokeLinecap="round"
					strokeLinejoin="round"
					fill="none"
				/>
				{/* inbound: viewer -> provider, drawn from right to left */}
				<path
					d="M58 58 H18"
					style={strokeStyle(inboundColor)}
					strokeWidth="3"
					strokeLinecap="round"
					fill="none"
				/>
				<path
					d="M24 49 L14 58 L24 67"
					style={strokeStyle(inboundColor)}
					strokeWidth="3"
					strokeLinecap="round"
					strokeLinejoin="round"
					fill="none"
				/>
			</svg>
		</div>
	);
}

export default FlowIndicator;