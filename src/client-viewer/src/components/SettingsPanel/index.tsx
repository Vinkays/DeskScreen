import { useEffect, useState } from 'react';
import { Button, Divider, Icon, Tooltip } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import i18nInstance from '../../config/i18n';
import { AVAILABLE_LANGUAGES } from '../../constants/languages';
import './index.css';

interface SettingsPanelProps {
	isOpen: boolean;
	onClose: () => void;
	isOneToOne: boolean;
	setIsOneToOne: (value: boolean) => void;
}

const labelStyle: React.CSSProperties = {
	fontSize: '12px',
	color: '#e6ebf1',
	fontWeight: 600,
	marginBottom: '6px',
};

export default function SettingsPanel(props: SettingsPanelProps) {
	const { t, i18n } = useTranslation();
	const { isOpen, onClose, isOneToOne, setIsOneToOne } = props;
	const [currentLanguage, setCurrentLanguage] = useState(i18n.language || 'en');
	const [isLanguageListOpen, setIsLanguageListOpen] = useState(false);
	// phones get no hover hints: a long press tooltip only gets in the way
	const [isTouchOnly] = useState(() =>
		typeof window !== 'undefined' &&
		typeof window.matchMedia === 'function' &&
		window.matchMedia('(hover: none)').matches,
	);

	useEffect(() => {
		const syncLanguage = (): void => {
			setCurrentLanguage(i18nInstance.language || 'en');
		};
		i18nInstance.on('languageChanged', syncLanguage);
		i18nInstance.on('loaded', syncLanguage);
		return () => {
			i18nInstance.off('languageChanged', syncLanguage);
			i18nInstance.off('loaded', syncLanguage);
		};
	}, []);

	const handleLanguageSelect = (nextLanguage: string): void => {
		i18nInstance
			.changeLanguage(nextLanguage)
			.then(() => setCurrentLanguage(nextLanguage))
			.catch((err: Error) => {
				console.error('Error changing language:', err);
			});
	};

	// percentage caps resolve against the containing block, which is not what shrinks
	// on a phone; the visual viewport is, so the ceiling is measured in pixels here
	const [maxCardHeight, setMaxCardHeight] = useState<number | null>(null);

	useEffect(() => {
		if (!isOpen) {
			return undefined;
		}
		const measure = (): void => {
			const viewport = window.visualViewport;
			const visibleHeight = viewport ? viewport.height : window.innerHeight;
			const visibleTop = viewport ? viewport.offsetTop : 0;
			// 52px keeps the gear clear, 16px keeps the card off the bottom edge
			setMaxCardHeight(
				Math.max(180, Math.round(visibleHeight + visibleTop - 52 - 16)),
			);
		};
		measure();
		const viewport = window.visualViewport;
		viewport?.addEventListener('resize', measure);
		viewport?.addEventListener('scroll', measure);
		window.addEventListener('resize', measure);
		window.addEventListener('orientationchange', measure);
		return () => {
			viewport?.removeEventListener('resize', measure);
			viewport?.removeEventListener('scroll', measure);
			window.removeEventListener('resize', measure);
			window.removeEventListener('orientationchange', measure);
		};
	}, [isOpen]);

	if (!isOpen) return null;

	// the panel has to survive a short visible area: on phones the address bar can
	// eat a third of the screen, so the card shrinks and scrolls instead of
	// running past the frame
	return (
		<div
			className="settings-card"
			style={{
				// the wrapper is a viewport-sized flex box, so 100% here is exactly
				// "how much room is left below the gear"
				position: 'relative',
				zIndex: 20,
				width: 'min(248px, calc(100vw - 24px))',
				maxHeight: maxCardHeight ? `${maxCardHeight}px` : '100%',
				overflowY: 'auto',
				overscrollBehavior: 'contain',
				pointerEvents: 'auto',
				padding: '14px 14px 10px 14px',
				borderRadius: '8px',
				background: 'rgba(24, 26, 31, 0.94)',
				boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
				border: '1px solid rgba(255, 255, 255, 0.12)',
				color: '#f5f8fa',
			}}
		>
			<div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
				<span style={{ fontSize: '13px', fontWeight: 600 }}>
					{t('Settings')}
				</span>
				<Button
					minimal
					small
					icon={<Icon icon="cross" color="#ffffff" />}
					style={{ marginLeft: 'auto' }}
					onClick={onClose}
				/>
			</div>

			<div style={labelStyle}>{t('Language')}</div>
			{/* a native <select> hands the list to the OS, which happily draws 15
			    entries taller than a phone screen and cannot be styled or capped.
			    the list is drawn in the card instead so its height stays ours */}
			<button
				type="button"
				className="settings-language-trigger"
				onClick={() => setIsLanguageListOpen(!isLanguageListOpen)}
			>
				<span>
					{AVAILABLE_LANGUAGES.find((lang) => lang.code === currentLanguage)
						?.name ?? currentLanguage}
				</span>
				<Icon
					icon={isLanguageListOpen ? 'chevron-up' : 'chevron-down'}
					color="#ffffff"
					size={12}
				/>
			</button>
			{isLanguageListOpen && (
				<div className="settings-language-list">
					{AVAILABLE_LANGUAGES.map((lang) => (
						<button
							key={lang.code}
							type="button"
							className={
								lang.code === currentLanguage
									? 'settings-language-item is-active'
									: 'settings-language-item'
							}
							onClick={() => {
								handleLanguageSelect(lang.code);
								setIsLanguageListOpen(false);
							}}
						>
							{lang.name}
						</button>
					))}
				</div>
			)}

			<Divider style={{ margin: '12px 0', borderColor: 'rgba(255,255,255,0.12)' }} />

			<div style={labelStyle}>{t('Display mode')}</div>
			<div style={{ display: 'flex', gap: '8px' }}>
				{isTouchOnly ? (
					<>
						<Button
							icon={<Icon icon="zoom-to-fit" color="#ffffff" />}
							active={!isOneToOne}
							onClick={() => setIsOneToOne(false)}
							style={{ flex: 1, height: '32px', background: 'rgba(255,255,255,0.10)' }}
						/>
						<Button
							icon={<Icon icon="one-to-one" color="#ffffff" />}
							active={isOneToOne}
							onClick={() => setIsOneToOne(true)}
							style={{ flex: 1, height: '32px', background: 'rgba(255,255,255,0.10)' }}
						/>
					</>
				) : (
					<>
						<Tooltip content={t('Fit window')} position="bottom" minimal>
							<Button
								icon={<Icon icon="zoom-to-fit" color="#ffffff" />}
								active={!isOneToOne}
								onClick={() => setIsOneToOne(false)}
								style={{ flex: 1, height: '32px', background: 'rgba(255,255,255,0.10)' }}
							/>
						</Tooltip>
						<Tooltip content={t('Original 1:1')} position="bottom" minimal>
							<Button
								icon={<Icon icon="one-to-one" color="#ffffff" />}
								active={isOneToOne}
								onClick={() => setIsOneToOne(true)}
								style={{ flex: 1, height: '32px', background: 'rgba(255,255,255,0.10)' }}
							/>
						</Tooltip>
					</>
				)}
			</div>
		</div>
	);
}