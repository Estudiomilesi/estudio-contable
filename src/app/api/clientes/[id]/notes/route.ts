import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const resolvedParams = await params;
    const { searchParams } = new URL(request.url);
    const downloadNoteId = searchParams.get('downloadNoteId');

    if (downloadNoteId) {
      const note = await prisma.clientNote.findFirst({
        where: { id: downloadNoteId, clientId: resolvedParams.id },
        select: {
          attachmentName: true,
          attachmentMime: true,
          attachmentBase64: true
        }
      });
      if (!note || !note.attachmentBase64) {
        return NextResponse.json({ error: 'Adjunto no encontrado' }, { status: 404 });
      }
      return NextResponse.json(note);
    }

    const notes = await prisma.clientNote.findMany({
      where: { clientId: resolvedParams.id },
      select: {
        id: true,
        clientId: true,
        content: true,
        attachmentName: true,
        attachmentMime: true,
        createdBy: true,
        createdAt: true
      },
      orderBy: { createdAt: 'desc' }
    });
    return NextResponse.json(notes);
  } catch (error) {
    return NextResponse.json({ error: 'Error fetching notes' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { content, attachmentName, attachmentMime, attachmentBase64 } = await request.json();
    const resolvedParams = await params;
    const createdBy = request.headers.get('x-user-email') || 'Usuario Desconocido';

    if ((!content || !content.trim()) && !attachmentBase64) {
      return NextResponse.json({ error: 'Ingresá un texto o adjuntá un archivo.' }, { status: 400 });
    }

    // Límite de seguridad (~3MB en base64 ~4MB)
    if (attachmentBase64 && attachmentBase64.length > 4_200_000) {
      return NextResponse.json({ error: 'El archivo es demasiado grande (máximo 3 MB).' }, { status: 400 });
    }
    
    const note = await prisma.clientNote.create({
      data: {
        clientId: resolvedParams.id,
        content: (content || '').trim() || (attachmentName ? `Archivo adjunto: ${attachmentName}` : ''),
        attachmentName: attachmentName || null,
        attachmentMime: attachmentMime || null,
        attachmentBase64: attachmentBase64 || null,
        createdBy
      }
    });
    return NextResponse.json(note, { status: 201 });
  } catch (error) {
    console.error('Error creating note:', error);
    return NextResponse.json({ error: 'Error creating note' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const resolvedParams = await params;
    const { searchParams } = new URL(request.url);
    const noteId = searchParams.get('noteId');
    if (!noteId) {
      return NextResponse.json({ error: 'Falta noteId' }, { status: 400 });
    }

    await prisma.clientNote.deleteMany({
      where: {
        id: noteId,
        clientId: resolvedParams.id
      }
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting note:', error);
    return NextResponse.json({ error: 'Error deleting note' }, { status: 500 });
  }
}
