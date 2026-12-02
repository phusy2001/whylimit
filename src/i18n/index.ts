// All user-facing text. Plain-language first; the technical term is kept as a small note.

import { vi } from './vi';
import { en } from './en';
const get = (l: string) => (l === 'en' ? en : vi);

export { vi, en, get };
