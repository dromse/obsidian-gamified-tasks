# User Guide: Precision Deadlines

You can now set tasks to be due at a specific time of day using the `#due/` tag.

## Syntax
Use the format: `#due/day HH:mm` (24-hour format).

### Examples
- **Specific Time**: `#due/mon 08:30` (Due Monday at 8:30 AM)
- **End of Day**: `#due/fri` (Due Friday at 11:59 PM)
- **Weekend**: `#due/sun 14:00` (Due Sunday at 2:00 PM)

## How it works
- **Visibility**: A task will appear in your "Today" view from the start of its cycle until the exact moment of its deadline.
- **Automatic Reset**: Once the deadline passes, the task is automatically "reset" for the next cycle.
- **Failure Logging**: If you miss a deadline, a entry labeled `[missed_deadline]` will be added to your history log. This is perfect for tracking streaks and accountability!

## Pro-Tip
If you want a task to be due at the very end of a day, just use the day name without a time (e.g., `#due/wed`).
