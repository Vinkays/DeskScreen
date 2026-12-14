export interface AvailableLanguage {
	code: string;
	name: string;
}

// single source of truth: the settings panel and the waiting page picker both
// read this list, so adding a language only needs one edit
export const AVAILABLE_LANGUAGES: AvailableLanguage[] = [
	{ code: 'en', name: 'English' },
	{ code: 'es', name: 'Español' },
	{ code: 'de', name: 'Deutsch' },
	{ code: 'fr', name: 'Français' },
	{ code: 'ko', name: '한국어' },
	{ code: 'fi', name: 'Suomi' },
	{ code: 'it', name: 'Italiano' },
	{ code: 'da', name: 'Dansk' },
	{ code: 'sv', name: 'Svenska' },
	{ code: 'nl', name: 'Nederlands' },
	{ code: 'ua', name: 'Українська' },
	{ code: 'ru', name: 'Русский' },
	{ code: 'zh_CN', name: '简体中文' },
	{ code: 'zh_TW', name: '繁體中文' },
	{ code: 'ja', name: '日本語' },
];