/* istanbul ignore file */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import Backend from 'i18next-http-backend';

// don't want to use this?
// have a look at the Quick start guide
// for passing in lng and translations on init

// the viewer opens in Simplified Chinese by default, but whatever the user
// picked last time (here or in the player's settings panel) wins
const LANGUAGE_STORAGE_KEY = 'deskscreen-viewer-lang';

const getStoredLanguage = (): string | null => {
	try {
		return window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
	} catch {
		return null;
	}
};

i18n
	// load translation using http -> see /public/locales (i.e. https://github.com/i18next/react-i18next/tree/master/example/react/public/locales)
	// learn more: https://github.com/i18next/i18next-http-backend
	.use(Backend)
	// pass the i18n instance to react-i18next.
	.use(initReactI18next)
	// init i18next
	// for all options read: https://www.i18next.com/overview/configuration-options
	.init({
		lng: getStoredLanguage() || 'zh_CN',
		saveMissing: true,
		saveMissingTo: 'all',
		fallbackLng: 'zh_CN', // the viewer defaults to Simplified Chinese; the host can switch it on connect
		debug: false, // change to true to see debug message logs in browser console
		// whitelist: ['en', 'es', 'ru', 'ua', 'zh_CN', 'zh_TW', 'da', 'de', 'fi', 'ko', 'it', 'ja', 'nl', 'fr', 'sv'],
		backend: {
			// path where resources get loaded from
			loadPath: '/locales/{{lng}}/{{ns}}.json',
			// TODO: in future implement custom nodejs server that accepts missing translations POST requests and updates .missing.json files accordingly. Here is how to do so: https://www.robinwieruch.de/react-internationalization . it can be simple nodejs server that can be started when 'yarn dev' is running, need to ckagne package.json file then
			// path to post missing resources
			addPath: '/locales/{{lng}}/{{ns}}.json',
			// jsonIndent to use when storing json files
			jsonIndent: 2,
		},

		keySeparator: false, // we do not use keys in form messages.welcome

		interpolation: {
			escapeValue: false, // react already safes from xss
		},
	});

i18n.on('languageChanged', (lng) => {
	try {
		window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lng);
	} catch {
		// private mode or blocked storage: the choice just won't survive a reload
	}
});

export default i18n;
