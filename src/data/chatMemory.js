// the conversation outlives the chat component: leaving for a hidden page and coming back with "back"
// brings back the same messages, the unsent draft and the scroll position. it lasts until the page is reloaded
// or the chat is closed with esc.
export const memory = {
    open: false,        // the chat was open when the visitor left
    history: [],        // the messages
    draft: '',          // what was typed but not sent
    scrollTop: 0,
    atBottom: true,
    lead: 0,            // space above the greeting (see Chat.jsx)
    conversation: '',   // a random id for the anonymised logs (no link to who the visitor is)
};

export function forget() {
    Object.assign(memory, { open: false, history: [], draft: '', scrollTop: 0, atBottom: true, lead: 0, conversation: '' });
}
