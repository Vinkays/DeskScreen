import { useEffect, useRef, useState } from 'react';
import { Icon, Text } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import i18nInstance from '../../config/i18n';
import { AVAILABLE_LANGUAGES } from '../../constants/languages';
import './index.css';

// the waiting page has no settings panel yet, so the language has to be
// reachable from the page itself
export default function LanguagePicker() {
	const { t } = useTranslation();
	const [isOpen, setIsOpen] = useState(false);
	const [currentLanguage, setCurrentLanguage] = useState(
		i18nInstance.language || 'zh_CN',
	);
	const rootRef = useRef<HTMLDivElement>(null);
	const activeOptionRef = useRef<HTMLButtonElement>(null);

	// the default language sits near the bottom of the list, so opening the menu
	// has to bring the current choice into view instead of starting at the top
	useEffect(() => {
		if (!isOpen) {
			return;
		}
		const id = window.requestAnimationFrame(() => {
			activeOptionRef.current?.scrollIntoView({ block: 'nearest' });
		});
		return () => window.cancelAnimationFrame(id);
	}, [isOpen]);

	useEffect(() => {
		const syncLanguage = (): void => {
			setCurrentLanguage(i18nInstance.language || 'zh_CN');
		};
		i18nInstance.on('languageChanged', syncLanguage);
		i18nInstance.on('loaded', syncLanguage);
		return () => {
			i18nInstance.off('languageChanged', syncLanguage);
			i18nInstance.off('loaded', syncLanguage);
		};
	}, []);

	useEffect(() => {
		if (!isOpen) {
			return undefined;
		}
		const handlePointerDown = (event: MouseEvent | TouchEvent): void => {
			if (
				rootRef.current &&
				!rootRef.current.contains(event.target as Node)
			) {
				setIsOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				setIsOpen(false);
			}
		};
		document.addEventListener('mousedown', handlePointerDown);
		document.addEventListener('touchstart', handlePointerDown);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handlePointerDown);
			document.removeEventListener('touchstart', handlePointerDown);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [isOpen]);

	const currentLanguageName =
		AVAILABLE_LANGUAGES.find((lang) => lang.code === currentLanguage)?.name ||
		currentLanguage;

	const handleSelect = (code: string): void => {
		setIsOpen(false);
		i18nInstance.changeLanguage(code).catch((err: Error) => {
			console.error('Error changing language:', err);
		});
	};

	return (
		<div className="viewer-language-picker" ref={rootRef}>
			<button
				type="button"
				className="viewer-language-trigger"
				onClick={() => setIsOpen((open) => !open)}
				aria-haspopup="listbox"
				aria-expanded={isOpen}
				aria-label={t('Language') as string}
			>
				<Icon icon="globe" size={14} />
				<span className="viewer-language-trigger-label">
					{currentLanguageName}
				</span>
				<Icon icon={isOpen ? 'chevron-up' : 'chevron-down'} size={12} />
			</button>
			{isOpen ? (
				<div className="viewer-language-menu" role="listbox">
					<Text className="viewer-language-menu-title">
						{t('Language') as string}
					</Text>
					<div className="viewer-language-menu-list">
						{AVAILABLE_LANGUAGES.map((lang) => (
							<button
								type="button"
								key={lang.code}
								ref={
									lang.code === currentLanguage ? activeOptionRef : undefined
								}
								role="option"
								aria-selected={lang.code === currentLanguage}
								className={
									lang.code === currentLanguage
										? 'viewer-language-option is-active'
										: 'viewer-language-option'
								}
								onClick={() => handleSelect(lang.code)}
							>
								<span>{lang.name}</span>
								{lang.code === currentLanguage ? (
									<Icon icon="tick" size={12} />
								) : null}
							</button>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}