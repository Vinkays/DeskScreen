import { Row, Col } from 'react-flexbox-grid';
import SharingSourcePreviewCard from '../../SharingSourcePreviewCard';
import { IpcEvents } from '../../../../../common/IpcEvents.enum';

interface PreviewGridListProps {
	viewSharingIds: string[];
	isEntireScreen: boolean;
	handleNextEntireScreen: (sourceId?: string) => void;
	handleNextApplicationWindow: (sourceId?: string) => void;
}

export default function PreviewGridList(props: PreviewGridListProps) {
	const {
		viewSharingIds,
		isEntireScreen,
		handleNextEntireScreen,
		handleNextApplicationWindow,
	} = props;

	return (
		<Row
			center="xs"
			around="xs"
			style={{
				height: '90%',
			}}
		>
			{viewSharingIds.map((id) => {
				return (
					<Col xs={12} md={6} key={id}>
						<SharingSourcePreviewCard
							sharingSourceID={id}
							isChangeAppearanceOnHover
							onClickCard={async () => {
								await window.electron.ipcRenderer.invoke(
									IpcEvents.SetDesktopCapturerSourceId,
									id,
								);
								// the picked id is passed along directly: reading it back from a
								// session could come up empty and the click looked like a no-op
								if (isEntireScreen) {
									handleNextEntireScreen(id);
								} else {
									handleNextApplicationWindow(id);
								}
							}}
						/>
					</Col>
				);
			})}
		</Row>
	);
}
