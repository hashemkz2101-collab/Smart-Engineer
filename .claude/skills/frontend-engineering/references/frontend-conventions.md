# Frontend conventions

## State

- Model changes go through engine commands so undo and redo stay correct.
- Keep the saved version number with the model; a conflict (409) must offer a way to keep local work.
- Browser storage may be unavailable; wrap access. The session token is in `localStorage`
  (XSS exposure; review before release).

## Design-tool UI

- The canvas is SVG and reprocesses elements on pointer movement. Measure with large models before
  adding per-move work; memoize validation and derived geometry.
- Keyboard flow matters: Tab, Enter and Esc in the cursor input box.
- Touch input only draws today; pinch zoom is not implemented.

## Dashboards and file screens

- Show source, date and status of every engineering number.
- Uploads need progress, size limits and clear errors.

## Responsive and accessibility

- Label every input and button; keep focus visible; do not rely on colour alone.
- Check a narrow viewport and keyboard-only use. Record browsers actually tested.

## Windows

- The desktop CSP must be narrowed to the server domain before release.
- Building the installer needs Windows; do not report it as tested elsewhere.
