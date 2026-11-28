// Vite 8 given port 0 picks a free port, frees it, then binds it. Another test file running
// beside it can take the port in between ("Port N is already in use"). Try a new port then.
export async function listenOnFreePort(server, attempts = 3) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await server.listen();
		} catch (error) {
			if (attempt >= attempts || !/already in use/.test(error.message)) throw error;
		}
	}
}
