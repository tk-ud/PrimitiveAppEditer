import { NextResponse, type NextRequest } from 'next/server';

/** The generated `/` is not the Application's page: it opens /search, which opens /auth when no session can be restored. */
export function middleware(request: NextRequest) {
	return NextResponse.redirect(new URL('/search', request.url));
}

export const config = { matcher: '/' };
