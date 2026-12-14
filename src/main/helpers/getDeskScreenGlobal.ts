import { DeskScreenGlobal } from './initGlobals';

export const getDeskScreenGlobal = (): DeskScreenGlobal => {
	return global as unknown as DeskScreenGlobal;
};
