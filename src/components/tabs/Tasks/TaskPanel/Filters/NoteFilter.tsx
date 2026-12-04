import Input from "@components/reusable/Input";
import { useFilters } from "@providers/FiltersProvider";
import React, { useState } from "react";
import styles from "../../../../reusable/styles.module.css";

export default function NoteFilter(): React.JSX.Element {
	const { note, shouldShowCurrentNoteTasks } = useFilters();

	const [inputValue, setInputValue] = useState(note.value);

	const handleClick = (): void => {
		// Trim only when applying: trimming on every keystroke drops the space just typed,
		// so paths like "My Notes/Todo" could not be typed (#106).
		note.setValue(inputValue.trim());
	};

	return (
		<div className={styles.note}>
			<label htmlFor="noteFilter">Tasks from note:</label>

			<div className={styles.noteInputAndButton}>
				<Input
					className={styles.noteInput}
					type="text"
					name="noteFilter"
					id="noteFilter"
					placeholder="path/to/note"
					value={inputValue ? inputValue : ""}
					onChange={(e) => setInputValue(e.currentTarget.value)}
					disabled={shouldShowCurrentNoteTasks.value}
				/>

				<button onClick={handleClick}>Apply</button>
			</div>

			<div className="checkbox">
				<input
					type="checkbox"
					name="currentNote"
					id="currentNote"
					checked={shouldShowCurrentNoteTasks.value}
					onChange={() => shouldShowCurrentNoteTasks.setValue((prev) => !prev)}
				/>

				<label htmlFor="currentNote">Show tasks from current note</label>
			</div>
		</div>
	);
}
