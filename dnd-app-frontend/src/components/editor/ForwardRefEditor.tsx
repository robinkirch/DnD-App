'use client'
// ForwardRefEditor.tsx
import dynamic from 'next/dynamic'
import { forwardRef, type ReactNode } from "react"
import { type MDXEditorMethods, type MDXEditorProps} from '@mdxeditor/editor'


const Editor = dynamic(() => import('./InitializedEditor'), {
  ssr: false
})

export const ForwardRefEditor = forwardRef<MDXEditorMethods, MDXEditorProps & { toolbarExtra?: ReactNode }>((props, ref) => <Editor {...props} editorRef={ref} />)

// TS complains without the following line
ForwardRefEditor.displayName = 'ForwardRefEditor'