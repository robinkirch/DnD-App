'use client'

import type { ForwardedRef, ReactNode } from 'react'
import {
  headingsPlugin,
  listsPlugin,
  quotePlugin,
  thematicBreakPlugin,
  markdownShortcutPlugin,
  MDXEditor,
  type MDXEditorMethods,
  type MDXEditorProps,
  BoldItalicUnderlineToggles,
  ListsToggle,
  Separator,
  toolbarPlugin,
  UndoRedo,
  HighlightToggle,
  CreateLink,
  InsertImage,
  InsertTable,
  InsertThematicBreak,
  InsertAdmonition,
  linkPlugin,
  linkDialogPlugin,
  imagePlugin,
  tablePlugin,
  directivesPlugin,
  AdmonitionDirectiveDescriptor
} from '@mdxeditor/editor'

/** `toolbarExtra`: zusätzliche Knöpfe am Ende der Toolbar. `className`: Höhe des scrollenden Bereichs. */
export default function InitializedMDXEditor({ markdown, editorRef, onChange, onError, overlayContainer, className, toolbarExtra }: { editorRef: ForwardedRef<MDXEditorMethods> | null; toolbarExtra?: ReactNode } & MDXEditorProps) {
  return (
    <div className={`${className ?? 'max-h-[1000px]'} overflow-y-auto custom-scrollbar`}>
      <MDXEditor
        ref={editorRef}
        // Popups (Tooltips, Link-Dialog, Menüs) in den Body: sonst schneidet der scrollende Container sie ab
        overlayContainer={overlayContainer ?? (typeof document !== 'undefined' ? document.body : null)}
        onError={onError}
        markdown={markdown}
        onChange={onChange}
        contentEditableClassName="prose dark:prose-invert max-w-none min-h-32 p-4 focus:outline-none bg-white/10 backdrop-blur-md border border-white/20 rounded-lg shadow-xl"
        plugins={[
          headingsPlugin(),
          listsPlugin(),
          quotePlugin(),
          thematicBreakPlugin(),
          markdownShortcutPlugin(),
          // Links (auch Verweise `#ref/<typ>/<id>`); ohne linkPlugin scheitert das Laden von Markdown mit Links
          linkPlugin(),
          linkDialogPlugin(),
          // Jeder Toolbar-Knopf braucht sein Plugin, sonst stürzt der Editor beim Klick ab
          imagePlugin(),
          tablePlugin(),
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor], escapeUnknownTextDirectives: true }),
          toolbarPlugin({
            toolbarContents: () => (
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2">
                <UndoRedo />
                <BoldItalicUnderlineToggles />
                <ListsToggle />
                <Separator />
                <HighlightToggle />
                <CreateLink />
                <Separator />
                <InsertImage />
                <InsertTable />
                <Separator />
                <InsertThematicBreak />
                <InsertAdmonition />
                {toolbarExtra && <><Separator />{toolbarExtra}</>}
              </div>
            )
          })
        ]}
      />
    </div>
  )
}
