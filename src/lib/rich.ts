// What a note can hold, shared by the editor and the Markdown copy written for agents (src/lib/readable.ts).
// Undo is left to the Yjs binding.
import type { AnyExtension } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { DatabaseEmbed, PageLink, type TitleOf } from './blocks';
import { Mention } from './mention';
import { blockExtensions, type BlockUi } from './rich-blocks';
import { FileChip, ImageBlock, type MediaOptions } from './media';

export const richExtensions = (names: TitleOf & MediaOptions = {}, ui: BlockUi = {}): AnyExtension[] => [
  StarterKit.configure({
    underline: false, // Markdown has no underline
    undoRedo: false, // Collaboration's undo, which only undoes this device's own typing
    link: { openOnClick: false, autolink: true, protocols: ['mailto'], defaultProtocol: 'https' },
    dropcursor: { color: 'var(--acc)', width: 2 }, // where a dragged block will go
  }),
  TableKit,
  PageLink.configure(names),
  DatabaseEmbed.configure(names),
  Mention.configure({ title: names.title, mountMention: names.mountMention }),
  ...blockExtensions(ui),
  ImageBlock.configure({ media: names.media }),
  FileChip.configure({ media: names.media }),
];
