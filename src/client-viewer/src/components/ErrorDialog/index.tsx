import { Icon } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import './index.css';
import { type ErrorMessageType } from './ErrorMessageEnum';
import { ErrorMessage } from './ErrorMessageEnum';

interface ErrorDialogProps {
	isOpen: boolean;
	setIsOpen: (isOpen: boolean) => void;
	errorMessage: ErrorMessageType;
}

function ErrorDialog(props: ErrorDialogProps) {
	const { t } = useTranslation();
	const { errorMessage, isOpen, setIsOpen } = props;

	if (!isOpen) {
		return null;
	}

	const hint =
		errorMessage === ErrorMessage.VIEWER_SLOT_TAKEN
			? t('Wait until one of the viewers disconnects, then reload this page')
			: t('You may close this browser window then try to connect again');

	return (
		<div className="error-dialog-overlay" role="alertdialog" aria-modal="true">
			<div className="error-dialog-card">
				<div className="error-dialog-badge">
					<Icon icon="warning-sign" size={22} />
				</div>
				<h2 className="error-dialog-title">{t('Something went wrong')}</h2>
				<p className="error-dialog-reason">{t(`${errorMessage}`)}</p>
				<p className="error-dialog-hint">{hint}</p>
				<div className="error-dialog-actions">
					<button
						type="button"
						className="error-dialog-btn is-primary"
						onClick={() => {
							window.location.reload();
						}}
					>
						<Icon icon="refresh" size={14} />
						<span>{t('Try again')}</span>
					</button>
					<button
						type="button"
						className="error-dialog-btn is-ghost"
						onClick={() => {
							setIsOpen(false);
						}}
					>
						<span>{t('Close')}</span>
					</button>
				</div>
			</div>
		</div>
	);
}

export default ErrorDialog;