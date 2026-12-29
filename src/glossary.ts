// Literal spellings share one definition. Only introduce a tool when the learner
// can already see its name in the drill, an unlocked hint, or a worked example.
type Entry = [spellings: string[], meaning: string];

const concepts: Entry[] = [
  // Evidence and access reviews
  [["frozen exports"], "Snapshots taken at a particular time. Later changes in the source systems won’t appear in these files."],
  [["change ID"], "The identifier that links a deployment to its change request, even when the two lists have different row orders."],
  [["exception", "exceptions"], "An item that falls outside the review rule and needs follow-up."],
  [["full path", "full paths"], "A location starting at the filesystem root (/). It identifies the same file from any working directory."],
  [["modification time"], "When the contents of a file were last changed."],
  [["supplementary group", "supplementary members"], "An account has a primary group and can belong to additional groups that grant access."],
  [["roster"], "The owner’s list of people authorized to have a particular kind of access."],
  [["service account"], "An identity used by a program or scheduled job to perform its work."],
  [["root"], "The Linux administrator account. It can change system files and other users’ access."],
  [["sudoers"], "The policy that says who can run which commands as another user through sudo."],
  [["regular file"], "A file that stores bytes directly. Directories, devices and symbolic links are different file types."],
  [["mode", "modes"], "File permissions for the owner, group and everyone else. In each octal digit, read adds 4, write 2 and execute 1."],
  [["world-writable", "World-writable"], "The file’s permission bits grant write access to users outside its owner and group."],
  [["CSV"], "A text table with one record per row. Commas separate the fields in these exports."],

  // Remote access, logs and software inventory
  [["SSH"], "Secure Shell authenticates a remote system and protects a login session in transit."],
  [["sshd"], "The server process that accepts SSH connections and applies the login policy."],
  [["extended test mode"], "An sshd option that prints the effective configuration and exits without starting a server."],
  [["effective settings", "effective sshd settings", "effective algorithm lists"], "The values the server will use after reading its configuration, included files and defaults."],
  [["X11 forwarding"], "A way to display a remote program’s graphical windows on the SSH client."],
  [["Ciphers", "cipher", "cipher suite"], "A cipher protects the data sent over a connection. The negotiated key exchange is a separate choice."],
  [["MACs"], "Message authentication codes let the receiver check that a message came from a holder of the shared key and stayed intact."],
  [["Key exchange", "key exchange", "key establishment"], "How the two endpoints establish the shared secret used to derive their connection keys."],
  [["ECDH"], "Elliptic-curve Diffie–Hellman lets two parties derive a shared secret using their own private key and the other party’s public key."],
  [["audit records"], "Logs of events such as login attempts, including details about when and where they occurred."],
  [["source IP address"], "The address the server saw the connection come from. Several people may share that address."],
  [["installed packages", "package inventory"], "The software the local package manager records as installed, including its distribution-specific versions."],
  [["vulnerability advisory", "security advisory", "vendor advisory"], "A vendor notice identifying affected software and the releases that contain a fix."],
  [["distribution revision", "Debian revision"], "The part of a package version that identifies the distributor’s build, which may include backported fixes."],

  // Integrity, encryption and certificates
  [["archive"], "A file that bundles other files and their paths. It can contain more than the item you need to restore."],
  [["checksum", "SHA-256", "hashes", "digest"], "A value computed from bytes. Comparing it with a trusted reference lets you check whether the contents changed."],
  [["baseline"], "The reference state used to evaluate a later measurement or configuration."],
  [["encryption in transit"], "Protection for data while it moves between systems."],
  [["certificate", "certificates"], "A signed document that binds an identity, such as a server name, to a public key."],
  [["RSA"], "A public-key algorithm used here in certificates and digital signatures. Its key size is measured in bits."],
  [["plaintext"], "The original, unencrypted data. Anyone with read access can see its contents."],
  [["passphrase file"], "A file that supplies a secret to the encryption tool. Keep its contents out of the evidence you submit."],
  [["AES-256-CBC"], "AES with a 256-bit key in cipher block chaining mode. CBC alone does not authenticate the file."],
  [["PBKDF2"], "A method that derives a key from a passphrase using a salt and repeated calculations."],
  [["FIPS mode", "FIPS validation"], "FIPS requirements apply to a specific cryptographic module and operating environment. A system flag alone cannot establish validation."],
  [["providers", "provider"], "OpenSSL loads implementations of cryptographic operations from components called providers."],

  // Post-quantum migration
  [["asset register"], "An inventory of services and their business context—such as owner, exposure, criticality and data retention—that a technical scan alone cannot provide."],
  [["harvest-now, decrypt-later"], "Recording encrypted traffic today with the aim of decrypting it later if a quantum computer breaks the classical key exchange."],
  [["TLS 1.3"], "A version of Transport Layer Security. Its handshake establishes keys and selects how to protect data in transit."],
  [["SNI"], "Server Name Indication tells a TLS server which hostname the client wants so it can present the matching certificate."],
  [["PEM-encoded", "PEM"], "Privacy-Enhanced Mail format: Base64-encoded cryptographic data wrapped in BEGIN and END header lines so it can be stored as plain text."],
  [["trust anchor"], "A root or CA certificate the client trusts through its trust store or an explicit CA bundle."],
  [["P-384", "secp384r1"], "Two names for the same elliptic curve. Here it can be used for key exchange or for digital signatures."],
  [["X25519"], "A classical elliptic-curve key exchange using Curve25519."],
  [["classical key exchange"], "A key exchange based only on traditional public-key algorithms, such as elliptic-curve Diffie–Hellman."],
  [["hybrid group", "hybrid key establishment", "hybrid key exchange"], "A single key exchange that combines a classical shared secret with a post-quantum one."],
  [["ML-KEM", "ML-KEM-1024", "MLKEM"], "A post-quantum mechanism for establishing a shared secret. The number identifies the parameter set."],
  [["ML-DSA-87", "ML-DSA"], "A post-quantum digital signature algorithm. The signer uses a private key and the verifier uses the corresponding public key."],
  [["detached signature"], "A signature stored separately from the file it covers. Verification requires the original bytes and a trusted public key."],
  [["mirrors"], "Separate download locations that are supposed to serve copies of the same release."],
  [["loopback"], "A connection back to the same machine. The client and server here both run inside the practice machine."],
  [["fingerprint"], "A digest of the certificate’s bytes. Compare it with a trusted reference to identify that certificate."],
  [["ECDSA"], "An elliptic-curve algorithm for signing data. In TLS the server can use it to authenticate the handshake."],
  [["AES-256-GCM"], "An authenticated encryption algorithm that protects the confidentiality and integrity of the session data."],
  [["exit status"], "The number a command returns to the shell. Zero means success. A nonzero value signals a different outcome or an error."],

  // Filesystems and scheduling
  [["mount options"], "Settings the kernel applies to a filesystem at a particular mount point."],
  [["SUID"], "The set-user-ID bit can let an executable run with the file owner’s effective user ID."],
  [["noexec"], "Prevents direct execution of programs from this mount. An interpreter can still read a script there."],
  [["nodev"], "Stops the kernel from treating special files on this mount as devices."],
  [["nosuid"], "Ignores set-user-ID and set-group-ID bits and file capabilities when running programs from this mount."],
  [["crontab"], "A user’s schedule of recurring commands. Each entry describes when a command should run."],
  [["standard input"], "The stream a program reads by default. It can come from the keyboard, a file or another command."],
];

// Keep ordinary English words such as “find” and “sort” out of the command matcher.
const shell: Entry[] = [
  [["awk -F,"], "Read each line as comma-separated fields. $1 is the first field, $2 the second, and so on."],
  [["awk"], "Processes records one at a time, applying a condition and an action to each matching record."],
  [["NR==FNR", "NR == FNR"], "NR counts records across all inputs. FNR restarts for each file. Here the counts match while awk reads the first file."],
  [["OFS=,"], "Set awk’s output field separator to a comma. This keeps printed fields in CSV format."],
  [["FNR>1"], "Skip the first record of each file. In these exports that record is a header."],
  [["find"], "Walk a directory tree and test each entry against conditions such as owner, type or age."],
  [["-mtime"], "A find test based on the number of complete 24-hour periods since a file’s contents changed."],
  [["-perm"], "A find test for permission bits. A leading minus requires all the specified bits to be set."],
  [["-exec"], "Run a command on matches from find. The braces {} stand for the paths it found."],
  [["getent"], "Look up a user or group through the system’s configured account databases."],
  [["comm"], "Compare two sorted lists. Its three columns show lines unique to each input and lines common to both."],
  [["gpasswd"], "Manage group membership. Changing a membership leaves the account itself in place."],
  [["wheel"], "The group granted administrative access through sudo on this Alpine machine."],
  [["sudo"], "Run a permitted command as another user, usually root. On the Debian practice machine, sudo is also the name of the admin group."],
  [["visudo"], "Edit a sudo policy with locking and a syntax check before saving."],
  [["chmod"], "Change which users may read, write or execute a file."],
  [["install -m"], "Create a destination file with the specified permission mode."],
  [["sshd -T"], "Print the effective SSH server configuration after applying includes and defaults."],
  [["sshd -t"], "Check the SSH server configuration and host keys for errors without starting the service."],
  [["grep"], "Select lines that match a text pattern."],
  [["sort -u"], "Order the lines and keep one copy of each distinct line."],
  [["cut"], "Extract selected fields or character positions from each input line."],
  [["tr"], "Translate or remove characters from the input stream."],
  [["sed"], "Apply text edits, such as replacing a matching pattern, to an input stream."],
  [["apk"], "The Alpine package manager. Its local database records installed packages and their versions."],
  [["dpkg-query"], "Read Debian’s local database of package versions and installation states."],
  [["tar"], "Bundle files into an archive, list its contents or extract selected members."],
  [["sha256sum"], "Compute a SHA-256 digest or check files against a saved list of digests."],
  [["cmp"], "Compare two inputs byte by byte. With default options, identical inputs produce no output and a zero exit status."],
  [["diff -u"], "Show differences between two files with surrounding lines for context. Exit status 1 means differences were found. A larger value indicates an error."],
  [["openssl x509"], "Inspect a certificate, including its identity, validity period and public key."],
  [["-checkend"], "Ask OpenSSL whether the certificate will expire within a given number of seconds."],
  [["openssl help"], "List the subcommands built into this OpenSSL installation, such as list, s_client, pkey and pkeyutl."],
  [["-help"], "Print a summary of an OpenSSL subcommand’s options. OpenSSL writes help text to standard error, so redirect 2>&1 before piping to grep."],
  [["openssl list"], "Show the algorithms or components available to this OpenSSL installation."],
  [["openssl s_server"], "Start an OpenSSL test server. Here it accepts one local TLS connection using the supplied certificate and private key."],
  [["openssl s_client"], "Connect as a TLS client. Read its report to see which options the two endpoints agreed to use."],
  [["-groups"], "Limit the key exchange groups this endpoint will offer or accept. Colons separate alternatives."],
  [["-servername"], "Send the Server Name Indication (SNI) hostname in the TLS ClientHello so the server presents the matching certificate."],
  [["-verify_hostname"], "Check that the server certificate’s subject or SAN matches the expected hostname."],
  [["-verify_return_error"], "Exit with a nonzero error if certificate verification fails instead of continuing the connection."],
  [["-brief"], "Ask the TLS client for a short connection report. OpenSSL writes it to standard error."],
  [["nginx -s reload"], "Signal the running nginx master process to load updated configuration files cleanly without dropping active listeners."],
  [["nginx -t"], "Parse and validate nginx configuration files without reloading the running workers."],
  [["nginx -h"], "Print nginx command-line options, including the flags for testing and signaling a running server. Writes to standard error."],
  [["nginx"], "A web server and TLS reverse proxy. Virtual host files under /etc/nginx/conf.d/ define its listeners and TLS settings."],
  [["ssl_ecdh_curve"], "An nginx directive listing the colon-separated TLS key exchange groups this server accepts, in preference order."],
  [["ssl_protocols"], "An nginx directive specifying which TLS protocol versions the server will accept."],
  [["ss -tlnp"], "List listening (-l) TCP (-t) sockets with numeric ports (-n) and owning processes (-p, requires root)."],
  [["mlkem768x25519-sha256"], "OpenSSH’s hybrid key exchange combining X25519 with ML-KEM-768."],
  [["openssl pkey"], "Inspect or convert a key. The -pubin flag tells OpenSSL to read a public key."],
  [["openssl pkeyutl -verify"], "Check a signature against the supplied data and public key. The command reports whether verification succeeded."],
  [["openssl pkeyutl"], "Public-key utility for signing, verifying and key operations. Run openssl pkeyutl -help to inspect its flags."],
  [["-rawin"], "Pass the unhashed file bytes directly to the signature algorithm. ML-DSA hashes internally per FIPS 204, so it requires -rawin."],
  [["openssl dgst"], "Compute digests or verify traditional hash-then-sign signatures. ML-DSA hashes internally, so verify it with openssl pkeyutl -verify -rawin instead."],
  [["basename"], "Strip the directory prefix and an optional suffix from a file path, leaving just the bare name."],
  [["findmnt"], "Inspect mounted filesystems and the options the kernel is using for each one."],
  [["tee"], "Copy standard input to a file and also send it to standard output, so you can read what you save."],
  [["|"], "A pipe sends the output of the command on the left to the input of the command on the right."],
  [[">"], "Redirect standard output into a file, replacing its previous contents."],
  [["2>&1"], "Send standard error to the same destination as standard output. This includes diagnostic lines in a pipe or saved report."],
  [["</dev/null"], "Give the program an empty input stream. Here the client finishes after the handshake without sending an application request."],
  [["2>/dev/null"], "Send the command’s error output to a discard device. Its normal output follows a separate path."],
];

function matcher(entries: Entry[]) {
  const meanings = new Map<string, string>();
  for (const [names, text] of entries) for (const name of names) meanings.set(name, text);
  const names = [...meanings.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // Avoid matching pieces of paths, filenames, longer commands and operators.
  const pattern = new RegExp(`(?<![\\w./$|>-])(?:${names.join("|")})(?![\\w/|=>&-]|\\.\\w)`, "g");
  return function* (text: string) {
    for (const match of text.matchAll(pattern)) {
      yield { at: match.index, name: match[0], meaning: meanings.get(match[0])! };
    }
  };
}

export const proseTerms = matcher(concepts);
export const codeTerms = matcher([...concepts, ...shell]);
