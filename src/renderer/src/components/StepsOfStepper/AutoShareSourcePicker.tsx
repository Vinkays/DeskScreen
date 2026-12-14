import { useCallback, useState } from 'react';
import { Button, H5, Text } from '@blueprintjs/core';
import { Col, Row } from 'react-flexbox-grid';
import { useTranslation } from 'react-i18next';
import ChooseAppOrScreenOverlay from './ChooseAppOrScreenOverlay/ChooseAppOrScreenOverlay';
import SharingSourcePreviewCard from '../SharingSourcePreviewCard';
import { IpcEvents } from '../../../../common/IpcEvents.enum';

export type AutoShareSourceKind = 'screen' | 'window';

interface SourcePickerProps {
	sourceId: string | null;
	sourceKind: AutoShareSourceKind;
	isViewerConnected?: boolean;
	onPick: (sourceId: string, kind: AutoShareSourceKind) => void;
	onClear: () => void;
}

const bigButtonStyle: React.CSSProperties = {
	height: '84px',
	width: '150px',
	borderRadius: '16px',
	fontSize: '15px',
};

/**
 * The sharing source is chosen up front: the host decides what to share while
 * waiting, and a connected viewer starts being served right away.
 */
export default function AutoShareSourcePicker(props: SourcePickerProps) {
	const { sourceId, sourceKind, isViewerConnected, onPick, onClear } = props;
	const { t } = useTranslation();
	const [isOverlayOpen, setIsOverlayOpen] = useState(false);
	const [isEntireScreen, setIsEntireScreen] = useState(true);

	// the picked id comes straight from the card that was clicked; the session is
// only asked as a fallback, because it is gone once viewers are being served
	const handlePicked = useCallback(
		async (kind: AutoShareSourceKind, pickedId?: string): Promise<void> => {
			setIsOverlayOpen(false);
			const id: string | undefined =
				pickedId ||
				(await window.electron.ipcRenderer.invoke(
					IpcEvents.GetWaitingForConnectionSharingSessionSourceId,
				));
			if (id) onPick(id, kind);
		},
		[onPick],
	);

	return (
		<div id="auto-share-source-picker" style={{ width: '100%' }}>
			<Row center="xs">
				<Col xs={12} style={{ textAlign: 'center' }}>
					<H5 style={{ marginBottom: '10px' }}>{t('share-source-title')}</H5>
				</Col>
			</Row>
			<Row center="xs">
				<Col xs={6} style={{ display: 'flex', justifyContent: 'flex-end' }}>
					<Button
						icon="desktop"
						style={bigButtonStyle}
						intent={sourceKind === 'screen' && sourceId ? 'primary' : 'none'}
						onClick={() => {
							setIsEntireScreen(true);
							setIsOverlayOpen(true);
						}}
					>
						{t('entire-screen')}
					</Button>
				</Col>
				<Col xs={6} style={{ display: 'flex', justifyContent: 'flex-start' }}>
					<Button
						icon="application"
						style={{ ...bigButtonStyle, marginLeft: '12px' }}
						intent={sourceKind === 'window' && sourceId ? 'primary' : 'none'}
						onClick={() => {
							setIsEntireScreen(false);
							setIsOverlayOpen(true);
						}}
					>
						{t('application-window')}
					</Button>
				</Col>
			</Row>
			<Row center="xs" style={{ marginTop: '14px' }}>
				<Col xs={12} style={{ textAlign: 'center' }}>
					{sourceId ? (
						<>
							<div style={{ maxWidth: '230px', margin: '0 auto' }}>
								<SharingSourcePreviewCard sharingSourceID={sourceId} />
							</div>
							<Text style={{ display: 'block', marginTop: '8px' }}>
								{t('auto-share-ready')}
								{': '}
								{sourceKind === 'screen'
									? t('entire-screen')
									: t('application-window')}
							</Text>
							<Button
								small
								minimal
								intent="danger"
								icon="cross"
								style={{ marginTop: '2px', color: '#C23030', fontWeight: 600 }}
								onClick={onClear}
							>
								{t('clear')}
							</Button>
						</>
					) : (
						<Text className="bp3-text-muted">{t('share-source-empty')}</Text>
					)}
				</Col>
			</Row>
			<Row center="xs" style={{ marginTop: '6px' }}>
				<Col xs={12} style={{ textAlign: 'center' }}>
					<Text
						className="bp3-text-muted"
						style={{ fontSize: '12px', color: isViewerConnected ? '#C23030' : undefined }}
					>
						{isViewerConnected
							? t('share-source-while-connected-hint')
							: t('share-source-hint')}
					</Text>
				</Col>
			</Row>
			<ChooseAppOrScreenOverlay
				isEntireScreenToShareChosen={isEntireScreen}
				isChooseAppOrScreenOverlayOpen={isOverlayOpen}
				handleClose={() => setIsOverlayOpen(false)}
				handleNextEntireScreen={(sourceId?: string) => {
					void handlePicked('screen', sourceId);
				}}
				handleNextApplicationWindow={(sourceId?: string) => {
					void handlePicked('window', sourceId);
				}}
				isWaylandSession={false}
			/>
		</div>
	);
}