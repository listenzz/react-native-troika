#import "RNArchiveTar.h"

#import <algorithm>
#import <errno.h>
#import <map>
#import <math.h>
#import <stdio.h>
#import <stdlib.h>
#import <string>
#import <string.h>
#import <sys/stat.h>
#import <unistd.h>
#import <vector>
#import <zlib.h>

namespace {

static const size_t kTarBlockSize = 512;
static const int64_t kMaxOctalSize = 077777777777LL; // 8 GiB - 1

class TarInputSource {
public:
	virtual ~TarInputSource() {}
	virtual int64_t read(uint8_t *dst, size_t len, NSError **error) = 0;
	virtual BOOL finish(RNArchiveTaskContext *ctx, NSError **error) = 0;
	virtual int64_t compressedBytesRead() const = 0;
	virtual int64_t totalSourceBytes() const = 0;
};

class FileTarInputSource final : public TarInputSource {
public:
	FileTarInputSource(FILE *fp, int64_t totalBytes) : _fp(fp), _totalBytes(totalBytes), _bytesRead(0) {}
	~FileTarInputSource() override {
		if (_fp != nullptr) {
			fclose(_fp);
			_fp = nullptr;
		}
	}

	int64_t read(uint8_t *dst, size_t len, NSError **error) override {
		size_t n = fread(dst, 1, len, _fp);
		if (ferror(_fp)) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Error reading TAR source file");
			}
			return -1;
		}
		_bytesRead += (int64_t)n;
		return (int64_t)n;
	}

	BOOL finish(RNArchiveTaskContext *ctx, NSError **error) override {
		return YES;
	}

	int64_t compressedBytesRead() const override {
		return _bytesRead;
	}

	int64_t totalSourceBytes() const override {
		return _totalBytes;
	}

private:
	FILE *_fp;
	int64_t _totalBytes;
	int64_t _bytesRead;
};

class GzipTarInputSource final : public TarInputSource {
public:
	GzipTarInputSource(FILE *fp, int64_t totalBytes)
		: _fp(fp),
		  _totalBytes(totalBytes),
		  _compressedRead(0),
		  _inBuf(RNArchiveStreamBufferSize),
		  _initialized(NO),
		  _sawStreamEnd(NO),
		  _eofReached(NO) {
		memset(&_zs, 0, sizeof(_zs));
	}

	~GzipTarInputSource() override {
		if (_initialized) {
			inflateEnd(&_zs);
			_initialized = NO;
		}
		if (_fp != nullptr) {
			fclose(_fp);
			_fp = nullptr;
		}
	}

	BOOL init(NSError **error) {
		if (inflateInit2(&_zs, MAX_WBITS + 16) != Z_OK) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to initialize GZIP stream for tar.gz");
			}
			return NO;
		}
		_initialized = YES;
		return YES;
	}

	int64_t read(uint8_t *dst, size_t len, NSError **error) override {
		if (len == 0) {
			return 0;
		}
		if (_eofReached) {
			return 0;
		}

		size_t producedTotal = 0;
		while (producedTotal < len) {
			if (_zs.avail_in == 0) {
				size_t nRead = fread(_inBuf.data(), 1, _inBuf.size(), _fp);
				if (ferror(_fp)) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error reading tar.gz source file");
					}
					return -1;
				}
				if (nRead == 0) {
					if (!_sawStreamEnd) {
						if (error) {
							*error = RNArchiveMakeError(@"ECORRUPT", @"Unexpected end of tar.gz GZIP stream");
						}
						return -1;
					}
					_eofReached = YES;
					break;
				}
				_compressedRead += (int64_t)nRead;
				_zs.next_in = _inBuf.data();
				_zs.avail_in = (uInt)nRead;
			}

			if (_sawStreamEnd) {
				if (_zs.avail_in == 1) {
					uint8_t firstByte = _zs.next_in[0];
					_inBuf[0] = firstByte;
					size_t extra = fread(_inBuf.data() + 1, 1, _inBuf.size() - 1, _fp);
					if (ferror(_fp)) {
						if (error) {
							*error = RNArchiveMakeError(@"EIO", @"Error reading tar.gz source file");
						}
						return -1;
					}
					_compressedRead += (int64_t)extra;
					_zs.next_in = _inBuf.data();
					_zs.avail_in = (uInt)(1 + extra);
				}
				if (_zs.avail_in < 2 || _zs.next_in[0] != 0x1F || _zs.next_in[1] != 0x8B) {
					if (error) {
						*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid trailing data in tar.gz stream");
					}
					return -1;
				}
				if (inflateReset(&_zs) != Z_OK) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Failed to reset GZIP stream for concatenated member");
					}
					return -1;
				}
				_sawStreamEnd = NO;
			}

			_zs.next_out = dst + producedTotal;
			_zs.avail_out = (uInt)(len - producedTotal);
			int zRet = inflate(&_zs, Z_NO_FLUSH);
			if (zRet != Z_OK && zRet != Z_STREAM_END && zRet != Z_BUF_ERROR) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Corrupt tar.gz stream (zlib error %d)", zRet]);
				}
				return -1;
			}
			producedTotal = len - _zs.avail_out;
			if (zRet == Z_STREAM_END) {
				_sawStreamEnd = YES;
			}
		}

		return (int64_t)producedTotal;
	}

	BOOL finish(RNArchiveTaskContext *ctx, NSError **error) override {
		// Drain any trailing zero padding blocks and verify the GZIP trailer (CRC-32 & ISIZE).
		uint8_t drainBuf[4096];
		while (!_eofReached) {
			if (![ctx checkCancelled:error]) {
				return NO;
			}
			int64_t n = read(drainBuf, sizeof(drainBuf), error);
			if (n < 0) {
				return NO;
			}
			if (n == 0) {
				break;
			}
		}
		return YES;
	}

	int64_t compressedBytesRead() const override {
		return _compressedRead - (int64_t)_zs.avail_in;
	}

	int64_t totalSourceBytes() const override {
		return _totalBytes;
	}

private:
	FILE *_fp;
	int64_t _totalBytes;
	int64_t _compressedRead;
	std::vector<uint8_t> _inBuf;
	z_stream _zs;
	BOOL _initialized;
	BOOL _sawStreamEnd;
	BOOL _eofReached;
};

class TarOutputSink {
public:
	virtual ~TarOutputSink() {}
	virtual BOOL write(const uint8_t *src, size_t len, NSError **error) = 0;
	virtual BOOL finish(NSError **error) = 0;
	virtual int64_t bytesWritten() const = 0;
};

class FileTarOutputSink final : public TarOutputSink {
public:
	explicit FileTarOutputSink(FILE *fp) : _fp(fp), _written(0) {}
	~FileTarOutputSink() override {
		if (_fp != nullptr) {
			fclose(_fp);
			_fp = nullptr;
		}
	}

	BOOL write(const uint8_t *src, size_t len, NSError **error) override {
		if (len == 0) {
			return YES;
		}
		if (fwrite(src, 1, len, _fp) != len) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Error writing TAR output file");
			}
			return NO;
		}
		_written += (int64_t)len;
		return YES;
	}

	BOOL finish(NSError **error) override {
		if (fflush(_fp) != 0 || fsync(fileno(_fp)) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to flush TAR output file");
			}
			return NO;
		}
		fclose(_fp);
		_fp = nullptr;
		return YES;
	}

	int64_t bytesWritten() const override {
		return _written;
	}

private:
	FILE *_fp;
	int64_t _written;
};

class GzipTarOutputSink final : public TarOutputSink {
public:
	explicit GzipTarOutputSink(FILE *fp)
		: _fp(fp), _written(0), _outBuf(RNArchiveStreamBufferSize), _initialized(NO) {
		memset(&_zs, 0, sizeof(_zs));
	}

	~GzipTarOutputSink() override {
		if (_initialized) {
			deflateEnd(&_zs);
			_initialized = NO;
		}
		if (_fp != nullptr) {
			fclose(_fp);
			_fp = nullptr;
		}
	}

	BOOL init(int level, NSError **error) {
		if (deflateInit2(&_zs, level, Z_DEFLATED, MAX_WBITS + 16, 8, Z_DEFAULT_STRATEGY) != Z_OK) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to initialize GZIP compressor for tar.gz");
			}
			return NO;
		}
		_initialized = YES;
		return YES;
	}

	BOOL write(const uint8_t *src, size_t len, NSError **error) override {
		if (len == 0) {
			return YES;
		}
		_zs.next_in = (Bytef *)src;
		_zs.avail_in = (uInt)len;
		while (_zs.avail_in > 0) {
			_zs.next_out = _outBuf.data();
			_zs.avail_out = (uInt)_outBuf.size();
			int ret = deflate(&_zs, Z_NO_FLUSH);
			if (ret == Z_STREAM_ERROR) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"GZIP deflate error during tar.gz creation");
				}
				return NO;
			}
			size_t produced = _outBuf.size() - _zs.avail_out;
			if (produced > 0) {
				if (fwrite(_outBuf.data(), 1, produced, _fp) != produced) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error writing tar.gz output file");
					}
					return NO;
				}
				_written += (int64_t)produced;
			}
		}
		return YES;
	}

	BOOL finish(NSError **error) override {
		_zs.next_in = nullptr;
		_zs.avail_in = 0;
		int ret = Z_OK;
		do {
			_zs.next_out = _outBuf.data();
			_zs.avail_out = (uInt)_outBuf.size();
			ret = deflate(&_zs, Z_FINISH);
			if (ret == Z_STREAM_ERROR) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed to finalize GZIP stream for tar.gz");
				}
				return NO;
			}
			size_t produced = _outBuf.size() - _zs.avail_out;
			if (produced > 0) {
				if (fwrite(_outBuf.data(), 1, produced, _fp) != produced) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error writing final tar.gz bytes");
					}
					return NO;
				}
				_written += (int64_t)produced;
			}
		} while (ret != Z_STREAM_END);

		deflateEnd(&_zs);
		_initialized = NO;

		if (fflush(_fp) != 0 || fsync(fileno(_fp)) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to flush tar.gz output file");
			}
			return NO;
		}
		fclose(_fp);
		_fp = nullptr;
		return YES;
	}

	int64_t bytesWritten() const override {
		return _written;
	}

private:
	FILE *_fp;
	int64_t _written;
	std::vector<uint8_t> _outBuf;
	z_stream _zs;
	BOOL _initialized;
};

static BOOL ReadExact(TarInputSource &src, uint8_t *dst, size_t len, BOOL *outEOFAtStart, NSError **error) {
	if (outEOFAtStart) {
		*outEOFAtStart = NO;
	}
	size_t total = 0;
	while (total < len) {
		int64_t n = src.read(dst + total, len - total, error);
		if (n < 0) {
			return NO;
		}
		if (n == 0) {
			if (total == 0 && outEOFAtStart != nullptr) {
				*outEOFAtStart = YES;
				return YES;
			}
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Unexpected end of TAR archive");
			}
			return NO;
		}
		total += (size_t)n;
	}
	return YES;
}

static BOOL SkipBytes(TarInputSource &src, int64_t count, RNArchiveTaskContext *ctx, NSError **error) {
	uint8_t scratch[16 * 1024];
	int64_t remaining = count;
	while (remaining > 0) {
		if (![ctx checkCancelled:error]) {
			return NO;
		}
		size_t toRead = (size_t)std::min<int64_t>((int64_t)sizeof(scratch), remaining);
		if (!ReadExact(src, scratch, toRead, nullptr, error)) {
			return NO;
		}
		remaining -= (int64_t)toRead;
	}
	return YES;
}

static BOOL IsAllZeroBlock(const uint8_t *block) {
	for (size_t i = 0; i < kTarBlockSize; i++) {
		if (block[i] != 0) {
			return NO;
		}
	}
	return YES;
}

static BOOL ParseTarNumber(const uint8_t *buf, size_t len, int64_t *outValue) {
	if (len == 0) {
		return NO;
	}
	// GNU base-256 binary encoding (high bit set on first byte).
	if ((buf[0] & 0x80) != 0) {
		BOOL negative = (buf[0] & 0x40) != 0;
		if (negative) {
			// Ensure all leading high bytes are sign-extension 0xFF so the value fits int64_t.
			uint64_t signedAcc = ~0ULL;
			signedAcc = (signedAcc << 7) | (buf[0] & 0x7F);
			for (size_t i = 1; i < len; i++) {
				if ((signedAcc >> 56) != 0xFFULL) {
					return NO;
				}
				signedAcc = (signedAcc << 8) | buf[i];
			}
			if ((signedAcc & (1ULL << 63)) == 0) {
				return NO;
			}
			*outValue = (int64_t)signedAcc;
			return YES;
		}
		uint64_t acc = (uint64_t)(buf[0] & 0x7F);
		for (size_t i = 1; i < len; i++) {
			if ((acc >> 56) != 0) {
				return NO;
			}
			acc = (acc << 8) | buf[i];
		}
		if (acc > (uint64_t)INT64_MAX) {
			return NO;
		}
		*outValue = (int64_t)acc;
		return YES;
	}

	size_t i = 0;
	while (i < len && (buf[i] == ' ' || buf[i] == '\0')) {
		i++;
	}
	if (i == len) {
		*outValue = 0;
		return YES;
	}
	int64_t val = 0;
	while (i < len && buf[i] != '\0' && buf[i] != ' ') {
		if (buf[i] < '0' || buf[i] > '7') {
			return NO;
		}
		if (val > (INT64_MAX >> 3)) {
			return NO;
		}
		val = (val << 3) | (buf[i] - '0');
		i++;
	}
	*outValue = val;
	return YES;
}

static BOOL VerifyTarChecksum(const uint8_t *block) {
	int64_t stored = 0;
	if (!ParseTarNumber(block + 148, 8, &stored)) {
		return NO;
	}
	int64_t unsignedSum = 0;
	int64_t signedSum = 0;
	for (size_t i = 0; i < kTarBlockSize; i++) {
		if (i >= 148 && i < 156) {
			unsignedSum += ' ';
			signedSum += ' ';
		} else {
			unsignedSum += block[i];
			signedSum += (int8_t)block[i];
		}
	}
	return stored == unsignedSum || stored == signedSum;
}

static std::string ExtractNullTerminatedString(const uint8_t *buf, size_t maxLen) {
	size_t n = 0;
	while (n < maxLen && buf[n] != '\0') {
		n++;
	}
	return std::string((const char *)buf, n);
}

static NSString *DecodeUtf8OrLatin1(const std::string &str) {
	if (str.empty()) {
		return @"";
	}
	NSString *utf8 = [[NSString alloc] initWithBytes:str.data() length:str.size() encoding:NSUTF8StringEncoding];
	if (utf8 != nil) {
		return utf8;
	}
	NSString *latin1 = [[NSString alloc] initWithBytes:str.data() length:str.size() encoding:NSISOLatin1StringEncoding];
	return latin1 ?: @"";
}

static const size_t kMaxPaxKeys = 4096;
static const int64_t kMaxConsecutiveMetaHeaders = 64;

static std::string TruncateUtf8Safe(const std::string &input, size_t maxBytes) {
	if (input.size() <= maxBytes) {
		return input;
	}
	size_t cut = maxBytes;
	while (cut > 0 && ((unsigned char)input[cut] & 0xC0) == 0x80) {
		cut--;
	}
	return input.substr(0, cut);
}

static void ParsePaxRecords(const uint8_t *data, size_t len, std::map<std::string, std::string> &outMap) {
	size_t pos = 0;
	while (pos < len) {
		size_t spacePos = pos;
		while (spacePos < len && data[spacePos] != ' ') {
			if (data[spacePos] < '0' || data[spacePos] > '9') {
				return;
			}
			spacePos++;
		}
		if (spacePos == pos || spacePos >= len) {
			return;
		}
		std::string lenStr((const char *)(data + pos), spacePos - pos);
		errno = 0;
		unsigned long long recLen = strtoull(lenStr.c_str(), nullptr, 10);
		size_t headerLen = (spacePos - pos) + 1;
		if (errno == ERANGE || recLen <= headerLen || recLen > len - pos) {
			return;
		}
		size_t bodyStart = spacePos + 1;
		size_t bodyEnd = pos + (size_t)recLen;
		if (bodyEnd > bodyStart && data[bodyEnd - 1] == '\n') {
			bodyEnd -= 1;
		}
		if (bodyEnd > bodyStart) {
			const uint8_t *eq = (const uint8_t *)memchr(data + bodyStart, '=', bodyEnd - bodyStart);
			if (eq != nullptr) {
				std::string key((const char *)(data + bodyStart), (size_t)(eq - (data + bodyStart)));
				std::string val((const char *)(eq + 1), (size_t)((data + bodyEnd) - (eq + 1)));
				if (!key.empty() && (outMap.size() < kMaxPaxKeys || outMap.find(key) != outMap.end())) {
					outMap[key] = val;
				}
			}
		}
		pos += (size_t)recLen;
	}
}

static std::string NormalizeEntryPathForList(const std::string &raw) {
	std::string p = raw;
	std::replace(p.begin(), p.end(), '\\', '/');
	while (p.size() >= 2 && p[0] == '.' && p[1] == '/') {
		p.erase(0, 2);
	}
	while (p.size() > 1 && p.back() == '/') {
		p.pop_back();
	}
	if (p == ".") {
		return "";
	}
	return p;
}

static std::string FormatPaxRecord(const std::string &key, const std::string &value) {
	std::string suffix = " " + key + "=" + value + "\n";
	size_t totalLen = suffix.size() + 1;
	while (true) {
		std::string lenStr = std::to_string(totalLen);
		size_t candidate = lenStr.size() + suffix.size();
		if (candidate == totalLen) {
			return lenStr + suffix;
		}
		totalLen = candidate;
	}
}

static void WriteOctal(uint8_t *dst, size_t width, uint64_t value) {
	memset(dst, '0', width - 1);
	dst[width - 1] = '\0';
	size_t idx = width - 1;
	while (idx > 0) {
		idx--;
		dst[idx] = (uint8_t)('0' + (value & 7));
		value >>= 3;
	}
}

static BOOL WriteTarHeaderBlock(
	TarOutputSink &sink,
	const std::string &nameUtf8,
	uint8_t typeFlag,
	uint64_t size,
	int64_t mtimeSec,
	uint32_t mode,
	NSError **error
) {
	uint8_t header[kTarBlockSize];
	memset(header, 0, sizeof(header));

	std::string baseName = nameUtf8;
	std::string prefix;
	if (baseName.size() > 100) {
		// Split into ustar prefix (<= 155) + name (<= 100) when possible.
		size_t splitAt = baseName.rfind('/', 155);
		if (splitAt != std::string::npos && splitAt > 0 && (baseName.size() - splitAt - 1) <= 100) {
			prefix = baseName.substr(0, splitAt);
			baseName = baseName.substr(splitAt + 1);
		} else {
			baseName = TruncateUtf8Safe(baseName, 100);
		}
	}

	memcpy(header, baseName.data(), std::min<size_t>(baseName.size(), 100));
	WriteOctal(header + 100, 8, mode);
	WriteOctal(header + 108, 8, 0); // uid
	WriteOctal(header + 116, 8, 0); // gid
	WriteOctal(header + 124, 12, size <= (uint64_t)kMaxOctalSize ? size : 0);
	uint64_t clampedMtime = (mtimeSec > 0 && mtimeSec <= kMaxOctalSize) ? (uint64_t)mtimeSec : 0;
	WriteOctal(header + 136, 12, clampedMtime);

	memset(header + 148, ' ', 8);
	header[156] = typeFlag;

	memcpy(header + 257, "ustar", 5);
	header[262] = '\0';
	header[263] = '0';
	header[264] = '0';

	if (!prefix.empty()) {
		memcpy(header + 345, prefix.data(), std::min<size_t>(prefix.size(), 155));
	}

	uint64_t checksum = 0;
	for (size_t i = 0; i < kTarBlockSize; i++) {
		checksum += header[i];
	}
	WriteOctal(header + 148, 7, checksum);
	header[155] = ' ';

	return sink.write(header, kTarBlockSize, error);
}

static BOOL WriteTarPadding(TarOutputSink &sink, uint64_t payloadSize, NSError **error) {
	size_t rem = (size_t)(payloadSize % kTarBlockSize);
	if (rem == 0) {
		return YES;
	}
	uint8_t zeros[kTarBlockSize];
	memset(zeros, 0, sizeof(zeros));
	return sink.write(zeros, kTarBlockSize - rem, error);
}

static BOOL NeedsPaxHeader(const std::string &archivePath, uint64_t fileSize, int64_t mtimeSec) {
	if (archivePath.size() > 100 || fileSize > (uint64_t)kMaxOctalSize || mtimeSec < 0 || mtimeSec > kMaxOctalSize) {
		return YES;
	}
	for (unsigned char c : archivePath) {
		if (c >= 0x80) {
			return YES;
		}
	}
	return NO;
}

static TarInputSource * _Nullable OpenTarInput(NSString *sourcePath, BOOL gzipCompressed, NSError **error) {
	struct stat st;
	if (stat(sourcePath.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(errNo == ENOENT ? @"ENOENT" : @"EIO", [NSString stringWithFormat:@"Source archive not found: %@", sourcePath]);
		}
		return nullptr;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Source path is a directory: %@", sourcePath]);
		}
		return nullptr;
	}
	if (st.st_size == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"ECORRUPT", @"Archive file is empty");
		}
		return nullptr;
	}

	FILE *fp = fopen(sourcePath.fileSystemRepresentation, "rb");
	if (fp == nullptr) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open archive (%s): %@", strerror(errNo), sourcePath]);
		}
		return nullptr;
	}

	if (gzipCompressed) {
		GzipTarInputSource *gz = new GzipTarInputSource(fp, (int64_t)st.st_size);
		if (!gz->init(error)) {
			delete gz;
			return nullptr;
		}
		return gz;
	}
	return new FileTarInputSource(fp, (int64_t)st.st_size);
}

static BOOL ProcessTarStream(
	TarInputSource &input,
	BOOL extractMode,
	NSString * _Nullable canonicalDestDir,
	BOOL overwrite,
	BOOL rejectSymlinks,
	int64_t maxEntries,
	int64_t maxTotalBytes,
	RNArchiveTaskContext *ctx,
	NSMutableArray<NSDictionary<NSString *, id> *> * _Nullable outEntries,
	int64_t * _Nullable outEntryCount,
	int64_t * _Nullable outBytesWritten,
	NSError **error
) {
	std::map<std::string, std::string> globalPax;
	std::map<std::string, std::string> nextPax;
	std::string gnuLongName;
	BOOL hasGnuLongName = NO;

	int64_t inspectedEntries = 0;
	int64_t entryCount = 0;
	int64_t consecutiveMetaHeaders = 0;
	int64_t totalBytesWritten = 0;
	int64_t totalSourceBytes = input.totalSourceBytes();
	uint8_t header[kTarBlockSize];
	std::vector<uint8_t> copyBuf(RNArchiveStreamBufferSize);

	while (true) {
		if (![ctx checkCancelled:error]) {
			return NO;
		}

		BOOL eofAtStart = NO;
		if (!ReadExact(input, header, kTarBlockSize, &eofAtStart, error)) {
			return NO;
		}
		if (eofAtStart) {
			break;
		}

		if (IsAllZeroBlock(header)) {
			// Standard TAR ends with two consecutive zero blocks (tolerate single zero block + EOF).
			BOOL secondEOF = NO;
			uint8_t secondBlock[kTarBlockSize];
			if (!ReadExact(input, secondBlock, kTarBlockSize, &secondEOF, error)) {
				return NO;
			}
			break;
		}

		if (!VerifyTarChecksum(header)) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid TAR header checksum");
			}
			return NO;
		}

		int64_t entrySize = 0;
		if (!ParseTarNumber(header + 124, 12, &entrySize) || entrySize < 0) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid TAR entry size");
			}
			return NO;
		}

		int64_t mtimeSec = 0;
		ParseTarNumber(header + 136, 12, &mtimeSec);
		double mtimeDouble = (double)mtimeSec;

		uint8_t typeFlag = header[156];
		size_t padding = (entrySize % kTarBlockSize) == 0 ? 0 : (kTarBlockSize - (size_t)(entrySize % kTarBlockSize));

		// Meta headers: PAX global ('g'), PAX per-entry ('x'), GNU LongName ('L'), GNU LongLink ('K').
		if (typeFlag == 'x' || typeFlag == 'g' || typeFlag == 'L' || typeFlag == 'K') {
			consecutiveMetaHeaders += 1;
			if (consecutiveMetaHeaders > kMaxConsecutiveMetaHeaders) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", @"Too many consecutive TAR metadata headers");
				}
				return NO;
			}
			if (entrySize > 4 * 1024 * 1024) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", @"TAR metadata header exceeds safety limit");
				}
				return NO;
			}
			std::vector<uint8_t> meta((size_t)entrySize);
			if (entrySize > 0 && !ReadExact(input, meta.data(), (size_t)entrySize, nullptr, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}
			if (typeFlag == 'g') {
				ParsePaxRecords(meta.data(), meta.size(), globalPax);
			} else if (typeFlag == 'x') {
				ParsePaxRecords(meta.data(), meta.size(), nextPax);
			} else if (typeFlag == 'L') {
				size_t strLen = meta.size();
				while (strLen > 0 && meta[strLen - 1] == '\0') {
					strLen--;
				}
				gnuLongName.assign((const char *)meta.data(), strLen);
				hasGnuLongName = YES;
			}
			continue;
		}
		consecutiveMetaHeaders = 0;

		// Resolve entry name precedence: PAX path > GNU LongName > ustar prefix/name > name.
		std::string nameField = ExtractNullTerminatedString(header, 100);
		std::string fullName = nameField;
		if (memcmp(header + 257, "ustar", 5) == 0) {
			std::string prefixField = ExtractNullTerminatedString(header + 345, 155);
			if (!prefixField.empty()) {
				fullName = prefixField + "/" + nameField;
			}
		}
		if (hasGnuLongName) {
			fullName = gnuLongName;
		}

		auto applyPax = [&](const std::map<std::string, std::string> &pax) -> BOOL {
			auto pathIt = pax.find("path");
			if (pathIt != pax.end()) {
				fullName = pathIt->second;
			}
			auto sizeIt = pax.find("size");
			if (sizeIt != pax.end()) {
				char *endPtr = nullptr;
				errno = 0;
				long long parsed = strtoll(sizeIt->second.c_str(), &endPtr, 10);
				if (errno == ERANGE || endPtr == sizeIt->second.c_str() || *endPtr != '\0' || parsed < 0) {
					if (error) {
						*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid PAX size attribute");
					}
					return NO;
				}
				entrySize = (int64_t)parsed;
				padding = (entrySize % kTarBlockSize) == 0 ? 0 : (kTarBlockSize - (size_t)(entrySize % kTarBlockSize));
			}
			auto mtimeIt = pax.find("mtime");
			if (mtimeIt != pax.end()) {
				char *endPtr = nullptr;
				double parsedMtime = strtod(mtimeIt->second.c_str(), &endPtr);
				if (endPtr != mtimeIt->second.c_str() && *endPtr == '\0' && isfinite(parsedMtime)) {
					mtimeDouble = parsedMtime;
				}
			}
			return YES;
		};

		if (!applyPax(globalPax) || !applyPax(nextPax)) {
			return NO;
		}
		nextPax.clear();
		gnuLongName.clear();
		hasGnuLongName = NO;

		inspectedEntries += 1;
		if (maxEntries > 0 && inspectedEntries > maxEntries) {
			if (error) {
				*error = RNArchiveMakeError(@"ELIMIT_EXCEEDED", [NSString stringWithFormat:@"Archive entry count exceeds maxEntries (%lld)", maxEntries]);
			}
			return NO;
		}

		BOOL isDir = (typeFlag == '5') || ((typeFlag == '0' || typeFlag == '\0') && !fullName.empty() && fullName.back() == '/');
		BOOL isRegular = !isDir && (typeFlag == '0' || typeFlag == '\0');
		BOOL isSymlink = (typeFlag == '1' || typeFlag == '2');

		if (extractMode && fullName.find('\0') != std::string::npos) {
			if (error) {
				*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", @"Archive entry path contains NUL byte");
			}
			return NO;
		}

		NSString *rawNameNS = DecodeUtf8OrLatin1(fullName);

		if (!extractMode) {
			if (entrySize > 0 && !SkipBytes(input, entrySize, ctx, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}

			std::string cleanName = NormalizeEntryPathForList(fullName);
			if (cleanName.empty() && isDir) {
				continue;
			}
			NSString *entryType = isDir ? @"directory" : (isRegular ? @"file" : (isSymlink ? @"symlink" : @"other"));
			[outEntries addObject:@{
				@"path": DecodeUtf8OrLatin1(cleanName),
				@"type": entryType,
				@"size": @((double)(isDir ? 0 : entrySize)),
				@"compressedSize": @(-1.0),
				@"mtime": @(mtimeDouble > 0 ? mtimeDouble * 1000.0 : 0.0),
				@"isFile": @(isRegular),
				@"isDirectory": @(isDir),
			}];
			entryCount += 1;
			continue;
		}

		// Extraction mode.
		if (isSymlink) {
			if (rejectSymlinks) {
				if (error) {
					*error = RNArchiveMakeError(@"EUNSUPPORTED", [NSString stringWithFormat:@"Symlink/hardlink entry rejected by policy: %@", rawNameNS]);
				}
				return NO;
			}
			if (entrySize > 0 && !SkipBytes(input, entrySize, ctx, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}
			continue;
		}

		if (!isDir && !isRegular) {
			// Skip special entries (FIFO, device nodes, volume labels).
			if (entrySize > 0 && !SkipBytes(input, entrySize, ctx, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}
			continue;
		}

		NSString *normalizedRel = nil;
		BOOL skipEmptyRoot = NO;
		NSString *resolvedPath = RNArchiveValidateAndResolveExtractionPath(
			rawNameNS,
			canonicalDestDir,
			isDir,
			&normalizedRel,
			&skipEmptyRoot,
			error
		);
		if (resolvedPath == nil) {
			return NO;
		}
		if (skipEmptyRoot) {
			if (entrySize > 0 && !SkipBytes(input, entrySize, ctx, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}
			continue;
		}

		if (isDir) {
			if (!RNArchiveCreateExtractionDirectory(resolvedPath, canonicalDestDir, error)) {
				return NO;
			}
			if (entrySize > 0 && !SkipBytes(input, entrySize, ctx, error)) {
				return NO;
			}
			if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
				return NO;
			}
			RNArchiveSetFileMtime(resolvedPath, mtimeDouble);
			entryCount += 1;
			[ctx reportProgressForEntry:normalizedRel
					   processedEntries:entryCount
						   totalEntries:-1
						 processedBytes:input.compressedBytesRead()
							 totalBytes:totalSourceBytes
								  force:NO];
			continue;
		}

		// Regular file extraction.
		int fd = RNArchiveOpenSafeExtractionFile(resolvedPath, canonicalDestDir, overwrite, error);
		if (fd < 0) {
			return NO;
		}

		int64_t remaining = entrySize;
		BOOL fileOk = YES;
		while (remaining > 0) {
			if (![ctx checkCancelled:error]) {
				fileOk = NO;
				break;
			}
			size_t chunk = (size_t)std::min<int64_t>((int64_t)copyBuf.size(), remaining);
			if (!ReadExact(input, copyBuf.data(), chunk, nullptr, error)) {
				fileOk = NO;
				break;
			}
			if (maxTotalBytes > 0 && (int64_t)chunk > (maxTotalBytes - totalBytesWritten)) {
				if (error) {
					*error = RNArchiveMakeError(@"ELIMIT_EXCEEDED", [NSString stringWithFormat:@"Extracted size exceeds maxTotalBytes (%lld)", maxTotalBytes]);
				}
				fileOk = NO;
				break;
			}

			size_t writtenChunk = 0;
			while (writtenChunk < chunk) {
				ssize_t w = ::write(fd, copyBuf.data() + writtenChunk, chunk - writtenChunk);
				if (w < 0) {
					if (errno == EINTR) {
						continue;
					}
					if (error) {
						*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed writing extracted file: %@", resolvedPath]);
					}
					fileOk = NO;
					break;
				}
				writtenChunk += (size_t)w;
			}
			if (!fileOk) {
				break;
			}

			remaining -= (int64_t)chunk;
			totalBytesWritten += (int64_t)chunk;

			[ctx reportProgressForEntry:normalizedRel
					   processedEntries:entryCount
						   totalEntries:-1
						 processedBytes:input.compressedBytesRead()
							 totalBytes:totalSourceBytes
								  force:NO];
		}

		close(fd);
		if (!fileOk) {
			RNArchiveRemoveFileQuietly(resolvedPath);
			return NO;
		}

		if (padding > 0 && !SkipBytes(input, (int64_t)padding, ctx, error)) {
			return NO;
		}

		RNArchiveSetFileMtime(resolvedPath, mtimeDouble);
		entryCount += 1;
		[ctx reportProgressForEntry:normalizedRel
				   processedEntries:entryCount
					   totalEntries:-1
					 processedBytes:input.compressedBytesRead()
						 totalBytes:totalSourceBytes
							  force:NO];
	}

	if (!input.finish(ctx, error)) {
		return NO;
	}

	if (outEntryCount) {
		*outEntryCount = entryCount;
	}
	if (outBytesWritten) {
		*outBytesWritten = totalBytesWritten;
	}
	return YES;
}

} // namespace

NSArray<NSDictionary<NSString *, id> *> * _Nullable RNArchiveListTarEntries(
	NSString *rawSource,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *source = RNArchiveNormalizePath(rawSource, error);
	if (source == nil) {
		return nil;
	}
	int64_t maxEntries = RNArchiveOptionInt64(options, @"maxEntries", 100000);
	if (maxEntries < 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"maxEntries must be non-negative");
		}
		return nil;
	}

	TarInputSource *input = OpenTarInput(source, gzipCompressed, error);
	if (input == nullptr) {
		return nil;
	}

	NSMutableArray<NSDictionary<NSString *, id> *> *entries = [NSMutableArray array];
	BOOL ok = ProcessTarStream(*input, NO, nil, YES, NO, maxEntries, 0, ctx, entries, nullptr, nullptr, error);
	delete input;
	return ok ? entries : nil;
}

NSDictionary<NSString *, id> * _Nullable RNArchiveCreateTar(
	NSArray<NSString *> *rawSources,
	NSString *rawDestination,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *destination = RNArchiveNormalizePath(rawDestination, error);
	if (destination == nil) {
		return nil;
	}

	int64_t level = RNArchiveOptionInt64(options, @"level", 6);
	if (gzipCompressed && (level < 1 || level > 9)) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"GZIP compression level must be between 1 and 9");
		}
		return nil;
	}

	BOOL includeRootDir = RNArchiveOptionBool(options, @"includeRootDir", NO);
	BOOL overwrite = RNArchiveOptionBool(options, @"overwrite", YES);
	BOOL createParents = RNArchiveOptionBool(options, @"createParentDirectories", YES);
	BOOL atomic = RNArchiveOptionBool(options, @"atomic", YES);

	int64_t totalSourceBytes = 0;
	NSArray<RNArchiveSourceItem *> *items = RNArchiveCollectSources(rawSources, includeRootDir, destination, ctx, &totalSourceBytes, error);
	if (items == nil) {
		return nil;
	}

	if (!RNArchiveValidateDestinationForWrite(destination, overwrite, createParents, error)) {
		return nil;
	}

	NSString *writePath = atomic ? RNArchiveSiblingTempPath(destination) : destination;
	FILE *outFp = RNArchiveOpenOutputFileForWrite(writePath, atomic ? NO : overwrite, error);
	if (outFp == nullptr) {
		return nil;
	}

	TarOutputSink *sink = nullptr;
	if (gzipCompressed) {
		GzipTarOutputSink *gzSink = new GzipTarOutputSink(outFp);
		if (!gzSink->init((int)level, error)) {
			delete gzSink;
			RNArchiveRemoveFileQuietly(writePath);
			return nil;
		}
		sink = gzSink;
	} else {
		sink = new FileTarOutputSink(outFp);
	}

	std::vector<uint8_t> readBuf(RNArchiveStreamBufferSize);
	int64_t processedEntries = 0;
	int64_t totalEntries = (int64_t)items.count;
	int64_t uncompressedBytes = 0;
	BOOL ok = YES;

	for (RNArchiveSourceItem *item in items) {
		if (![ctx checkCancelled:error]) {
			ok = NO;
			break;
		}

		std::string archivePath(item.archivePath.UTF8String);
		if (item.isDirectory && !archivePath.empty() && archivePath.back() != '/') {
			archivePath.push_back('/');
		}

		int64_t mtimeSec = (int64_t)item.mtimeSeconds;
		FILE *inFp = nullptr;
		uint64_t fileSize = 0;

		if (!item.isDirectory) {
			inFp = fopen(item.diskPath.fileSystemRepresentation, "rb");
			if (inFp == nullptr) {
				int errNo = errno;
				if (error) {
					*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open source file (%s): %@", strerror(errNo), item.diskPath]);
				}
				ok = NO;
				break;
			}
			struct stat fileSt;
			if (fstat(fileno(inFp), &fileSt) == 0 && fileSt.st_size >= 0) {
				fileSize = (uint64_t)fileSt.st_size;
			} else {
				fileSize = (uint64_t)item.fileSize;
			}
		}

		if (NeedsPaxHeader(archivePath, fileSize, mtimeSec)) {
			std::string paxPayload = FormatPaxRecord("path", archivePath);
			if (fileSize > (uint64_t)kMaxOctalSize) {
				paxPayload += FormatPaxRecord("size", std::to_string(fileSize));
			}
			if (mtimeSec < 0 || mtimeSec > kMaxOctalSize) {
				paxPayload += FormatPaxRecord("mtime", std::to_string(mtimeSec));
			}
			std::string paxName = "PaxHeader/" + TruncateUtf8Safe(archivePath, 80);
			if (!WriteTarHeaderBlock(*sink, paxName, 'x', paxPayload.size(), mtimeSec, 0644, error) ||
				!sink->write((const uint8_t *)paxPayload.data(), paxPayload.size(), error) ||
				!WriteTarPadding(*sink, paxPayload.size(), error)) {
				if (inFp != nullptr) {
					fclose(inFp);
				}
				ok = NO;
				break;
			}
		}

		if (item.isDirectory) {
			if (!WriteTarHeaderBlock(*sink, archivePath, '5', 0, mtimeSec, 0755, error)) {
				ok = NO;
				break;
			}
			processedEntries += 1;
			[ctx reportProgressForEntry:item.archivePath
					   processedEntries:processedEntries
						   totalEntries:totalEntries
						 processedBytes:uncompressedBytes
							 totalBytes:totalSourceBytes
								  force:NO];
			continue;
		}

		if (!WriteTarHeaderBlock(*sink, archivePath, '0', fileSize, mtimeSec, 0644, error)) {
			fclose(inFp);
			ok = NO;
			break;
		}

		uint64_t remaining = fileSize;
		while (remaining > 0) {
			if (![ctx checkCancelled:error]) {
				ok = NO;
				break;
			}
			size_t toRead = (size_t)std::min<uint64_t>((uint64_t)readBuf.size(), remaining);
			size_t nRead = fread(readBuf.data(), 1, toRead, inFp);
			if (ferror(inFp) || nRead != toRead) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Source file changed or unreadable while archiving: %@", item.diskPath]);
				}
				ok = NO;
				break;
			}
			if (!sink->write(readBuf.data(), nRead, error)) {
				ok = NO;
				break;
			}
			remaining -= nRead;
			uncompressedBytes += (int64_t)nRead;

			[ctx reportProgressForEntry:item.archivePath
					   processedEntries:processedEntries
						   totalEntries:totalEntries
						 processedBytes:uncompressedBytes
							 totalBytes:totalSourceBytes
								  force:NO];
		}
		fclose(inFp);

		if (!ok) {
			break;
		}
		if (!WriteTarPadding(*sink, fileSize, error)) {
			ok = NO;
			break;
		}

		processedEntries += 1;
		[ctx reportProgressForEntry:item.archivePath
				   processedEntries:processedEntries
					   totalEntries:totalEntries
					 processedBytes:uncompressedBytes
						 totalBytes:totalSourceBytes
							  force:NO];
	}

	if (ok) {
		// End-of-archive marker: two 512-byte zero blocks.
		uint8_t eofBlocks[kTarBlockSize * 2];
		memset(eofBlocks, 0, sizeof(eofBlocks));
		if (!sink->write(eofBlocks, sizeof(eofBlocks), error) || !sink->finish(error)) {
			ok = NO;
		}
	}

	int64_t compressedBytes = sink->bytesWritten();
	delete sink;

	if (!ok) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	if (atomic && !RNArchiveAtomicReplace(writePath, destination, overwrite, error)) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	[ctx reportProgressForEntry:@""
			   processedEntries:processedEntries
				   totalEntries:totalEntries
				 processedBytes:uncompressedBytes
					 totalBytes:totalSourceBytes
						  force:YES];

	return @{
		@"path": destination,
		@"format": gzipCompressed ? @"tar.gz" : @"tar",
		@"entryCount": @((double)processedEntries),
		@"uncompressedBytes": @((double)uncompressedBytes),
		@"compressedBytes": @((double)compressedBytes),
	};
}

NSDictionary<NSString *, id> * _Nullable RNArchiveExtractTar(
	NSString *rawSource,
	NSString *rawDestination,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *source = RNArchiveNormalizePath(rawSource, error);
	if (source == nil) {
		return nil;
	}
	NSString *destination = RNArchiveNormalizePath(rawDestination, error);
	if (destination == nil) {
		return nil;
	}

	BOOL overwrite = RNArchiveOptionBool(options, @"overwrite", YES);
	NSString *symlinkPolicy = RNArchiveOptionString(options, @"symlinkPolicy", @"skip");
	if (![symlinkPolicy isEqualToString:@"skip"] && ![symlinkPolicy isEqualToString:@"reject"]) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"symlinkPolicy must be \"skip\" or \"reject\"");
		}
		return nil;
	}
	BOOL rejectSymlinks = [symlinkPolicy isEqualToString:@"reject"];
	int64_t maxEntries = RNArchiveOptionInt64(options, @"maxEntries", 100000);
	int64_t maxTotalBytes = RNArchiveOptionInt64(options, @"maxTotalBytes", 1024LL * 1024LL * 1024LL);
	if (maxEntries < 0 || maxTotalBytes < 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"maxEntries and maxTotalBytes must be non-negative");
		}
		return nil;
	}

	TarInputSource *input = OpenTarInput(source, gzipCompressed, error);
	if (input == nullptr) {
		return nil;
	}

	NSString *canonicalDest = RNArchiveEnsureDestinationDirectory(destination, error);
	if (canonicalDest == nil) {
		delete input;
		return nil;
	}

	int64_t totalSourceBytes = input->totalSourceBytes();
	int64_t entryCount = 0;
	int64_t bytesWritten = 0;
	BOOL ok = ProcessTarStream(
		*input,
		YES,
		canonicalDest,
		overwrite,
		rejectSymlinks,
		maxEntries,
		maxTotalBytes,
		ctx,
		nil,
		&entryCount,
		&bytesWritten,
		error
	);
	delete input;

	if (!ok) {
		return nil;
	}

	[ctx reportProgressForEntry:@""
			   processedEntries:entryCount
				   totalEntries:entryCount
				 processedBytes:totalSourceBytes
					 totalBytes:totalSourceBytes
						  force:YES];

	return @{
		@"path": destination,
		@"format": gzipCompressed ? @"tar.gz" : @"tar",
		@"entryCount": @((double)entryCount),
		@"bytesWritten": @((double)bytesWritten),
	};
}
