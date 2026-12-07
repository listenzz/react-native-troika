#import "RNArchiveZip.h"

#import <algorithm>
#import <errno.h>
#import <stdio.h>
#import <string>
#import <string.h>
#import <sys/stat.h>
#import <time.h>
#import <unistd.h>
#import <vector>
#import <zlib.h>

namespace {

static const uint32_t kZipLocalHeaderSig = 0x04034B50;
static const uint32_t kZipCentralHeaderSig = 0x02014B50;
static const uint32_t kZipEOCDSig = 0x06054B50;
static const uint32_t kZip64EOCDSig = 0x06064B50;
static const uint32_t kZip64LocatorSig = 0x07064B50;

static const uint16_t kZipMethodStore = 0;
static const uint16_t kZipMethodDeflate = 8;
static const uint16_t kZipFlagEncrypted = 0x0001;
static const uint16_t kZipFlagUtf8 = 0x0800;

static const uint16_t kExtraIdZip64 = 0x0001;
static const uint16_t kExtraIdExtTimestamp = 0x5455;
static const uint16_t kExtraIdUnicodePath = 0x7075;

static const uint64_t kZip32Max = 0xFFFFFFFFULL;
static const uint64_t kZip16Max = 0xFFFFULL;

static uint16_t ReadLE16(const uint8_t *p) {
	return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t ReadLE32(const uint8_t *p) {
	return (uint32_t)p[0] |
		((uint32_t)p[1] << 8) |
		((uint32_t)p[2] << 16) |
		((uint32_t)p[3] << 24);
}

static uint64_t ReadLE64(const uint8_t *p) {
	return (uint64_t)ReadLE32(p) | ((uint64_t)ReadLE32(p + 4) << 32);
}

static void WriteLE16(uint8_t *p, uint16_t v) {
	p[0] = (uint8_t)(v & 0xFF);
	p[1] = (uint8_t)((v >> 8) & 0xFF);
}

static void WriteLE32(uint8_t *p, uint32_t v) {
	p[0] = (uint8_t)(v & 0xFF);
	p[1] = (uint8_t)((v >> 8) & 0xFF);
	p[2] = (uint8_t)((v >> 16) & 0xFF);
	p[3] = (uint8_t)((v >> 24) & 0xFF);
}

static void WriteLE64(uint8_t *p, uint64_t v) {
	WriteLE32(p, (uint32_t)(v & 0xFFFFFFFFULL));
	WriteLE32(p + 4, (uint32_t)((v >> 32) & 0xFFFFFFFFULL));
}

static void UnixToDosTime(double unixSeconds, uint16_t *outDosTime, uint16_t *outDosDate) {
	time_t t = unixSeconds > 0 ? (time_t)unixSeconds : time(nullptr);
	struct tm tmBuf;
	localtime_r(&t, &tmBuf);
	int year = tmBuf.tm_year + 1900;
	if (year < 1980) {
		*outDosTime = 0;
		*outDosDate = (1 << 5) | 1;
		return;
	}
	if (year > 2107) {
		year = 2107;
	}
	*outDosTime = (uint16_t)(((tmBuf.tm_hour & 0x1F) << 11) |
		((tmBuf.tm_min & 0x3F) << 5) |
		((tmBuf.tm_sec / 2) & 0x1F));
	*outDosDate = (uint16_t)((((year - 1980) & 0x7F) << 9) |
		(((tmBuf.tm_mon + 1) & 0x0F) << 5) |
		(tmBuf.tm_mday & 0x1F));
}

static double DosToUnixTime(uint16_t dosTime, uint16_t dosDate) {
	if (dosDate == 0 && dosTime == 0) {
		return 0.0;
	}
	struct tm tmBuf;
	memset(&tmBuf, 0, sizeof(tmBuf));
	tmBuf.tm_year = ((dosDate >> 9) & 0x7F) + 80;
	tmBuf.tm_mon = ((dosDate >> 5) & 0x0F) - 1;
	tmBuf.tm_mday = (dosDate & 0x1F);
	tmBuf.tm_hour = (dosTime >> 11) & 0x1F;
	tmBuf.tm_min = (dosTime >> 5) & 0x3F;
	tmBuf.tm_sec = (dosTime & 0x1F) * 2;
	tmBuf.tm_isdst = -1;
	time_t t = mktime(&tmBuf);
	return t > 0 ? (double)t : 0.0;
}

struct ZipCDEntry {
	std::string rawName;
	uint16_t flags = 0;
	uint16_t method = 0;
	uint32_t crc32Value = 0;
	uint64_t compressedSize = 0;
	uint64_t uncompressedSize = 0;
	uint64_t localHeaderOffset = 0;
	double mtimeSeconds = 0.0;
	BOOL isDirectory = NO;
	BOOL isSymlink = NO;
	BOOL isEncrypted = NO;
};

struct WrittenZipEntry {
	std::string nameUtf8;
	uint16_t method = 0;
	uint16_t dosTime = 0;
	uint16_t dosDate = 0;
	uint32_t crc32Value = 0;
	uint64_t compressedSize = 0;
	uint64_t uncompressedSize = 0;
	uint64_t localHeaderOffset = 0;
	int64_t mtimeSec = 0;
	BOOL isDirectory = NO;
};

static NSString *DecodeZipName(const std::string &raw) {
	if (raw.empty()) {
		return @"";
	}
	NSString *utf8 = [[NSString alloc] initWithBytes:raw.data() length:raw.size() encoding:NSUTF8StringEncoding];
	if (utf8 != nil) {
		return utf8;
	}
	NSString *latin1 = [[NSString alloc] initWithBytes:raw.data() length:raw.size() encoding:NSISOLatin1StringEncoding];
	return latin1 ?: @"";
}

static std::string NormalizeZipPathForList(const std::string &raw) {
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

static BOOL ParseZipCentralDirectory(
	FILE *fp,
	uint64_t fileSize,
	int64_t maxEntries,
	RNArchiveTaskContext *ctx,
	std::vector<ZipCDEntry> &outEntries,
	NSError **error
) {
	if (fileSize < 22) {
		if (error) {
			*error = RNArchiveMakeError(@"ECORRUPT", @"File is too small to be a valid ZIP archive");
		}
		return NO;
	}

	uint64_t searchLen = std::min<uint64_t>(fileSize, 65535ULL + 22ULL);
	uint64_t searchStart = fileSize - searchLen;
	std::vector<uint8_t> tail((size_t)searchLen);
	if (fseeko(fp, (off_t)searchStart, SEEK_SET) != 0 || fread(tail.data(), 1, tail.size(), fp) != tail.size()) {
		if (error) {
			*error = RNArchiveMakeError(@"EIO", @"Failed reading ZIP end-of-central-directory");
		}
		return NO;
	}

	int64_t eocdRelPos = -1;
	for (int64_t pos = (int64_t)tail.size() - 22; pos >= 0; pos--) {
		if (ReadLE32(tail.data() + pos) == kZipEOCDSig) {
			uint16_t commentLen = ReadLE16(tail.data() + pos + 20);
			if ((uint64_t)(pos + 22 + commentLen) == tail.size()) {
				eocdRelPos = pos;
				break;
			}
		}
	}

	if (eocdRelPos < 0) {
		if (error) {
			*error = RNArchiveMakeError(@"ECORRUPT", @"ZIP End-of-Central-Directory record not found");
		}
		return NO;
	}

	const uint8_t *eocd = tail.data() + eocdRelPos;
	uint64_t eocdOffset = searchStart + (uint64_t)eocdRelPos;
	uint32_t diskNumber = ReadLE16(eocd + 4);
	uint32_t cdStartDisk = ReadLE16(eocd + 6);
	uint64_t diskEntries = ReadLE16(eocd + 8);
	uint64_t totalEntries = ReadLE16(eocd + 10);
	uint64_t cdSize = ReadLE32(eocd + 12);
	uint64_t cdOffset = ReadLE32(eocd + 16);

	// Check for ZIP64 EOCD Locator immediately preceding EOCD.
	if (eocdOffset >= 20 &&
		(diskNumber == kZip16Max || cdStartDisk == kZip16Max || diskEntries == kZip16Max ||
		 totalEntries == kZip16Max || cdSize == kZip32Max || cdOffset == kZip32Max)) {
		uint8_t locator[20];
		if (fseeko(fp, (off_t)(eocdOffset - 20), SEEK_SET) == 0 && fread(locator, 1, 20, fp) == 20 &&
			ReadLE32(locator) == kZip64LocatorSig) {
			uint64_t zip64EocdOffset = ReadLE64(locator + 8);
			uint8_t z64[56];
			if (fileSize < 56 ||
				zip64EocdOffset > fileSize - 56 ||
				fseeko(fp, (off_t)zip64EocdOffset, SEEK_SET) != 0 ||
				fread(z64, 1, 56, fp) != 56 ||
				ReadLE32(z64) != kZip64EOCDSig) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid ZIP64 End-of-Central-Directory record");
				}
				return NO;
			}
			diskNumber = ReadLE32(z64 + 16);
			cdStartDisk = ReadLE32(z64 + 20);
			diskEntries = ReadLE64(z64 + 24);
			totalEntries = ReadLE64(z64 + 32);
			cdSize = ReadLE64(z64 + 40);
			cdOffset = ReadLE64(z64 + 48);
		}
	}

	if (diskNumber != 0 || cdStartDisk != 0 || diskEntries != totalEntries) {
		if (error) {
			*error = RNArchiveMakeError(@"EUNSUPPORTED", @"Multi-disk ZIP archives are not supported");
		}
		return NO;
	}

	if (maxEntries > 0 && totalEntries > (uint64_t)maxEntries) {
		if (error) {
			*error = RNArchiveMakeError(@"ELIMIT_EXCEEDED", [NSString stringWithFormat:@"ZIP entry count (%llu) exceeds maxEntries (%lld)", totalEntries, maxEntries]);
		}
		return NO;
	}

	if (cdOffset > fileSize || cdSize > fileSize - cdOffset) {
		if (error) {
			*error = RNArchiveMakeError(@"ECORRUPT", @"ZIP Central Directory bounds exceed file size");
		}
		return NO;
	}

	if (fseeko(fp, (off_t)cdOffset, SEEK_SET) != 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EIO", @"Failed seeking to ZIP Central Directory");
		}
		return NO;
	}

	outEntries.clear();
	outEntries.reserve((size_t)std::min<uint64_t>(totalEntries, 65536ULL));

	uint64_t bytesRemaining = cdSize;
	for (uint64_t i = 0; i < totalEntries; i++) {
		if (![ctx checkCancelled:error]) {
			return NO;
		}
		if (bytesRemaining < 46) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Truncated ZIP Central Directory entry");
			}
			return NO;
		}
		uint8_t hdr[46];
		if (fread(hdr, 1, 46, fp) != 46 || ReadLE32(hdr) != kZipCentralHeaderSig) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid ZIP Central Directory header signature");
			}
			return NO;
		}

		uint16_t versionMadeBy = ReadLE16(hdr + 4);
		uint16_t flags = ReadLE16(hdr + 8);
		uint16_t method = ReadLE16(hdr + 10);
		uint16_t dosTime = ReadLE16(hdr + 12);
		uint16_t dosDate = ReadLE16(hdr + 14);
		uint32_t crc = ReadLE32(hdr + 16);
		uint64_t compSize = ReadLE32(hdr + 20);
		uint64_t uncompSize = ReadLE32(hdr + 24);
		uint16_t nameLen = ReadLE16(hdr + 28);
		uint16_t extraLen = ReadLE16(hdr + 30);
		uint16_t commentLen = ReadLE16(hdr + 32);
		uint32_t externalAttr = ReadLE32(hdr + 38);
		uint64_t localOffset = ReadLE32(hdr + 42);

		uint64_t varTotal = (uint64_t)nameLen + (uint64_t)extraLen + (uint64_t)commentLen;
		if (bytesRemaining < 46 + varTotal) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"ZIP Central Directory entry extends past directory end");
			}
			return NO;
		}
		bytesRemaining -= (46 + varTotal);

		std::string name(nameLen, '\0');
		if (nameLen > 0 && fread(&name[0], 1, nameLen, fp) != nameLen) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Failed reading ZIP entry filename");
			}
			return NO;
		}

		std::vector<uint8_t> extra(extraLen);
		if (extraLen > 0 && fread(extra.data(), 1, extraLen, fp) != extraLen) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", @"Failed reading ZIP extra fields");
			}
			return NO;
		}

		if (commentLen > 0 && fseeko(fp, (off_t)commentLen, SEEK_CUR) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed skipping ZIP entry comment");
			}
			return NO;
		}

		double mtimeSec = DosToUnixTime(dosTime, dosDate);

		// Parse Extra Fields (ZIP64, Extended Timestamp, Info-ZIP Unicode Path).
		size_t epos = 0;
		while (epos + 4 <= extra.size()) {
			uint16_t headerId = ReadLE16(extra.data() + epos);
			uint16_t dataSize = ReadLE16(extra.data() + epos + 2);
			epos += 4;
			if (epos + dataSize > extra.size()) {
				break;
			}
			const uint8_t *edata = extra.data() + epos;

			if (headerId == kExtraIdZip64) {
				size_t zpos = 0;
				if (uncompSize == kZip32Max && zpos + 8 <= dataSize) {
					uncompSize = ReadLE64(edata + zpos);
					zpos += 8;
				}
				if (compSize == kZip32Max && zpos + 8 <= dataSize) {
					compSize = ReadLE64(edata + zpos);
					zpos += 8;
				}
				if (localOffset == kZip32Max && zpos + 8 <= dataSize) {
					localOffset = ReadLE64(edata + zpos);
					zpos += 8;
				}
			} else if (headerId == kExtraIdExtTimestamp) {
				if (dataSize >= 5 && (edata[0] & 0x01) != 0) {
					int32_t utcTime = (int32_t)ReadLE32(edata + 1);
					if (utcTime > 0) {
						mtimeSec = (double)utcTime;
					}
				}
			} else if (headerId == kExtraIdUnicodePath) {
				if (dataSize >= 5 && edata[0] == 1) {
					uint32_t expectedNameCrc = ReadLE32(edata + 1);
					uLong actualNameCrc = crc32(0L, (const Bytef *)name.data(), (uInt)name.size());
					if ((uint32_t)actualNameCrc == expectedNameCrc) {
						name.assign((const char *)(edata + 5), dataSize - 5);
						flags |= kZipFlagUtf8;
					}
				}
			}

			epos += dataSize;
		}

		BOOL isSymlink = NO;
		BOOL isDir = (!name.empty() && (name.back() == '/' || name.back() == '\\'));
		uint16_t hostOs = (versionMadeBy >> 8);
		if (hostOs == 3 || hostOs == 19) {
			uint32_t unixMode = (externalAttr >> 16) & 0xFFFF;
			uint32_t fileType = unixMode & 0xF000;
			if (fileType == 0xA000) {
				isSymlink = YES;
				isDir = NO;
			} else if (fileType == 0x4000) {
				isDir = YES;
			}
		} else if ((externalAttr & 0x10) != 0 && uncompSize == 0) {
			// DOS directory attribute.
			isDir = YES;
		}

		ZipCDEntry entry;
		entry.rawName = std::move(name);
		entry.flags = flags;
		entry.method = method;
		entry.crc32Value = crc;
		entry.compressedSize = compSize;
		entry.uncompressedSize = uncompSize;
		entry.localHeaderOffset = localOffset;
		entry.mtimeSeconds = mtimeSec;
		entry.isDirectory = isDir;
		entry.isSymlink = isSymlink;
		entry.isEncrypted = (flags & kZipFlagEncrypted) != 0;
		outEntries.push_back(std::move(entry));
	}

	return YES;
}

static BOOL WriteAllToFile(FILE *fp, const uint8_t *data, size_t len, NSError **error) {
	if (len == 0) {
		return YES;
	}
	if (fwrite(data, 1, len, fp) != len) {
		if (error) {
			*error = RNArchiveMakeError(@"EIO", @"Failed writing ZIP output file");
		}
		return NO;
	}
	return YES;
}

} // namespace

NSArray<NSDictionary<NSString *, id> *> * _Nullable RNArchiveListZipEntries(
	NSString *rawSource,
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

	struct stat st;
	if (stat(source.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(errNo == ENOENT ? @"ENOENT" : @"EIO", [NSString stringWithFormat:@"ZIP archive not found: %@", source]);
		}
		return nil;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", source]);
		}
		return nil;
	}

	FILE *fp = fopen(source.fileSystemRepresentation, "rb");
	if (fp == nullptr) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open ZIP archive (%s): %@", strerror(errNo), source]);
		}
		return nil;
	}

	std::vector<ZipCDEntry> cdEntries;
	BOOL ok = ParseZipCentralDirectory(fp, (uint64_t)st.st_size, maxEntries, ctx, cdEntries, error);
	fclose(fp);
	if (!ok) {
		return nil;
	}

	NSMutableArray<NSDictionary<NSString *, id> *> *result = [NSMutableArray arrayWithCapacity:cdEntries.size()];
	for (const auto &entry : cdEntries) {
		std::string cleanName = NormalizeZipPathForList(entry.rawName);
		if (cleanName.empty() && entry.isDirectory) {
			continue;
		}
		NSString *typeStr = entry.isDirectory ? @"directory" : (entry.isSymlink ? @"symlink" : @"file");
		BOOL isFile = !entry.isDirectory && !entry.isSymlink;
		[result addObject:@{
			@"path": DecodeZipName(cleanName),
			@"type": typeStr,
			@"size": @((double)(entry.isDirectory ? 0 : entry.uncompressedSize)),
			@"compressedSize": @((double)(entry.isDirectory ? 0 : entry.compressedSize)),
			@"mtime": @(entry.mtimeSeconds > 0 ? entry.mtimeSeconds * 1000.0 : 0.0),
			@"isFile": @(isFile),
			@"isDirectory": @(entry.isDirectory),
		}];
	}

	return result;
}

NSDictionary<NSString *, id> * _Nullable RNArchiveCreateZip(
	NSArray<NSString *> *rawSources,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *destination = RNArchiveNormalizePath(rawDestination, error);
	if (destination == nil) {
		return nil;
	}

	int64_t level = RNArchiveOptionInt64(options, @"level", 6);
	if (level < 0 || level > 9) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"ZIP compression level must be between 0 and 9");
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

	std::vector<WrittenZipEntry> writtenEntries;
	writtenEntries.reserve(items.count);
	std::vector<uint8_t> inBuf(RNArchiveStreamBufferSize);
	std::vector<uint8_t> outBuf(RNArchiveStreamBufferSize);

	int64_t totalEntries = (int64_t)items.count;
	int64_t processedEntries = 0;
	int64_t totalUncompressed = 0;
	BOOL ok = YES;

	for (RNArchiveSourceItem *item in items) {
		if (![ctx checkCancelled:error]) {
			ok = NO;
			break;
		}

		std::string entryName(item.archivePath.UTF8String);
		if (item.isDirectory && !entryName.empty() && entryName.back() != '/') {
			entryName.push_back('/');
		}
		if (entryName.size() > 65535) {
			if (error) {
				*error = RNArchiveMakeError(@"EINVAL", @"ZIP entry path exceeds 65535 bytes");
			}
			ok = NO;
			break;
		}

		off_t lfhOffsetSigned = ftello(outFp);
		if (lfhOffsetSigned < 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed querying output ZIP offset");
			}
			ok = NO;
			break;
		}
		uint64_t lfhOffset = (uint64_t)lfhOffsetSigned;

		uint16_t dosTime = 0, dosDate = 0;
		UnixToDosTime(item.mtimeSeconds, &dosTime, &dosDate);
		uint16_t method = (item.isDirectory || level == 0) ? kZipMethodStore : kZipMethodDeflate;
		int64_t mtimeSec = (int64_t)item.mtimeSeconds;
		BOOL reserveZip64 = !item.isDirectory && ((uint64_t)item.fileSize >= 0xFFF00000ULL);

		// Build Local File Header extra field (optional ZIP64 + 0x5455 UTC mtime).
		std::vector<uint8_t> lfhExtra;
		if (reserveZip64) {
			lfhExtra.resize(20, 0);
			WriteLE16(lfhExtra.data(), kExtraIdZip64);
			WriteLE16(lfhExtra.data() + 2, 16);
		}
		if (mtimeSec > 0 && mtimeSec <= INT32_MAX) {
			size_t pos = lfhExtra.size();
			lfhExtra.resize(pos + 9);
			WriteLE16(lfhExtra.data() + pos, kExtraIdExtTimestamp);
			WriteLE16(lfhExtra.data() + pos + 2, 5);
			lfhExtra[pos + 4] = 0x01; // mtime present
			WriteLE32(lfhExtra.data() + pos + 5, (uint32_t)mtimeSec);
		}

		uint8_t lfh[30];
		memset(lfh, 0, sizeof(lfh));
		WriteLE32(lfh + 0, kZipLocalHeaderSig);
		WriteLE16(lfh + 4, reserveZip64 ? 45 : 20);
		WriteLE16(lfh + 6, kZipFlagUtf8);
		WriteLE16(lfh + 8, method);
		WriteLE16(lfh + 10, dosTime);
		WriteLE16(lfh + 12, dosDate);
		WriteLE16(lfh + 26, (uint16_t)entryName.size());
		WriteLE16(lfh + 28, (uint16_t)lfhExtra.size());

		if (!WriteAllToFile(outFp, lfh, sizeof(lfh), error) ||
			!WriteAllToFile(outFp, (const uint8_t *)entryName.data(), entryName.size(), error) ||
			!WriteAllToFile(outFp, lfhExtra.data(), lfhExtra.size(), error)) {
			ok = NO;
			break;
		}

		uint32_t entryCrc = 0;
		uint64_t entryCompressed = 0;
		uint64_t entryUncompressed = 0;

		if (!item.isDirectory) {
			FILE *inFp = fopen(item.diskPath.fileSystemRepresentation, "rb");
			if (inFp == nullptr) {
				int errNo = errno;
				if (error) {
					*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open source file (%s): %@", strerror(errNo), item.diskPath]);
				}
				ok = NO;
				break;
			}

			uLong runningCrc = crc32(0L, Z_NULL, 0);

			if (method == kZipMethodStore) {
				while (ok) {
					if (![ctx checkCancelled:error]) {
						ok = NO;
						break;
					}
					size_t nRead = fread(inBuf.data(), 1, inBuf.size(), inFp);
					if (ferror(inFp)) {
						if (error) {
							*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Error reading file: %@", item.diskPath]);
						}
						ok = NO;
						break;
					}
					if (nRead > 0) {
						runningCrc = crc32(runningCrc, inBuf.data(), (uInt)nRead);
						if (!WriteAllToFile(outFp, inBuf.data(), nRead, error)) {
							ok = NO;
							break;
						}
						entryUncompressed += nRead;
						entryCompressed += nRead;
						totalUncompressed += (int64_t)nRead;
						[ctx reportProgressForEntry:item.archivePath
								   processedEntries:processedEntries
									   totalEntries:totalEntries
									 processedBytes:totalUncompressed
										 totalBytes:totalSourceBytes
											  force:NO];
					}
					if (feof(inFp)) {
						break;
					}
				}
			} else {
				z_stream zs;
				memset(&zs, 0, sizeof(zs));
				if (deflateInit2(&zs, (int)level, Z_DEFLATED, -MAX_WBITS, 8, Z_DEFAULT_STRATEGY) != Z_OK) {
					fclose(inFp);
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Failed to initialize ZIP deflate compressor");
					}
					ok = NO;
					break;
				}

				while (ok) {
					if (![ctx checkCancelled:error]) {
						ok = NO;
						break;
					}
					size_t nRead = fread(inBuf.data(), 1, inBuf.size(), inFp);
					if (ferror(inFp)) {
						if (error) {
							*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Error reading file: %@", item.diskPath]);
						}
						ok = NO;
						break;
					}
					if (nRead > 0) {
						runningCrc = crc32(runningCrc, inBuf.data(), (uInt)nRead);
						entryUncompressed += nRead;
						totalUncompressed += (int64_t)nRead;
					}

					BOOL isEOF = feof(inFp) != 0;
					int flush = isEOF ? Z_FINISH : Z_NO_FLUSH;
					zs.next_in = inBuf.data();
					zs.avail_in = (uInt)nRead;

					int zRet = Z_OK;
					do {
						zs.next_out = outBuf.data();
						zs.avail_out = (uInt)outBuf.size();
						zRet = deflate(&zs, flush);
						if (zRet == Z_STREAM_ERROR) {
							if (error) {
								*error = RNArchiveMakeError(@"EIO", @"ZIP deflate stream error");
							}
							ok = NO;
							break;
						}
						size_t produced = outBuf.size() - zs.avail_out;
						if (produced > 0) {
							if (!WriteAllToFile(outFp, outBuf.data(), produced, error)) {
								ok = NO;
								break;
							}
							entryCompressed += produced;
						}
					} while ((zs.avail_out == 0 || (flush == Z_FINISH && zRet == Z_OK)) && ok);

					if (!ok) {
						break;
					}

					[ctx reportProgressForEntry:item.archivePath
							   processedEntries:processedEntries
								   totalEntries:totalEntries
								 processedBytes:totalUncompressed
									 totalBytes:totalSourceBytes
										  force:NO];

					if (isEOF) {
						if (zRet != Z_STREAM_END) {
							if (error) {
								*error = RNArchiveMakeError(@"EIO", @"Failed to finish ZIP deflate stream");
							}
							ok = NO;
						}
						break;
					}
				}
				deflateEnd(&zs);
			}
			fclose(inFp);

			if (!ok) {
				break;
			}
			entryCrc = (uint32_t)runningCrc;

			// Patch Local File Header CRC and sizes in-place.
			off_t endPos = ftello(outFp);
			if (endPos < 0 || fseeko(outFp, (off_t)(lfhOffset + 14), SEEK_SET) != 0) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed seeking to patch ZIP local header");
				}
				ok = NO;
				break;
			}
			BOOL needZip64Sizes = reserveZip64 || entryCompressed >= kZip32Max || entryUncompressed >= kZip32Max;
			if (needZip64Sizes && !reserveZip64) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Source file grew beyond ZIP32 limit while archiving: %@", item.diskPath]);
				}
				ok = NO;
				break;
			}
			uint8_t patch[12];
			WriteLE32(patch + 0, entryCrc);
			WriteLE32(patch + 4, needZip64Sizes ? (uint32_t)kZip32Max : (uint32_t)entryCompressed);
			WriteLE32(patch + 8, needZip64Sizes ? (uint32_t)kZip32Max : (uint32_t)entryUncompressed);
			if (!WriteAllToFile(outFp, patch, sizeof(patch), error)) {
				ok = NO;
				break;
			}
			if (reserveZip64) {
				uint64_t z64PayloadOffset = lfhOffset + 30 + entryName.size() + 4;
				uint8_t z64Sizes[16];
				WriteLE64(z64Sizes + 0, entryUncompressed);
				WriteLE64(z64Sizes + 8, entryCompressed);
				if (fseeko(outFp, (off_t)z64PayloadOffset, SEEK_SET) != 0 || !WriteAllToFile(outFp, z64Sizes, sizeof(z64Sizes), error)) {
					ok = NO;
					break;
				}
			}
			if (fseeko(outFp, endPos, SEEK_SET) != 0) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed seeking back to ZIP end");
				}
				ok = NO;
				break;
			}
		}

		WrittenZipEntry rec;
		rec.nameUtf8 = std::move(entryName);
		rec.method = method;
		rec.dosTime = dosTime;
		rec.dosDate = dosDate;
		rec.crc32Value = entryCrc;
		rec.compressedSize = entryCompressed;
		rec.uncompressedSize = entryUncompressed;
		rec.localHeaderOffset = lfhOffset;
		rec.mtimeSec = mtimeSec;
		rec.isDirectory = item.isDirectory;
		writtenEntries.push_back(std::move(rec));

		processedEntries += 1;
		[ctx reportProgressForEntry:item.archivePath
				   processedEntries:processedEntries
					   totalEntries:totalEntries
					 processedBytes:totalUncompressed
						 totalBytes:totalSourceBytes
							  force:NO];
	}

	uint64_t finalArchiveBytes = 0;

	if (ok) {
		off_t cdOffsetSigned = ftello(outFp);
		if (cdOffsetSigned < 0) {
			ok = NO;
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed querying Central Directory offset");
			}
		} else {
			uint64_t cdOffset = (uint64_t)cdOffsetSigned;
			for (const auto &rec : writtenEntries) {
				BOOL z64Uncomp = rec.uncompressedSize >= kZip32Max;
				BOOL z64Comp = rec.compressedSize >= kZip32Max;
				BOOL z64Off = rec.localHeaderOffset >= kZip32Max;

				std::vector<uint8_t> cdExtra;
				if (z64Uncomp || z64Comp || z64Off) {
					uint16_t z64Len = (uint16_t)((z64Uncomp ? 8 : 0) + (z64Comp ? 8 : 0) + (z64Off ? 8 : 0));
					cdExtra.resize(4 + z64Len);
					WriteLE16(cdExtra.data(), kExtraIdZip64);
					WriteLE16(cdExtra.data() + 2, z64Len);
					size_t p = 4;
					if (z64Uncomp) {
						WriteLE64(cdExtra.data() + p, rec.uncompressedSize);
						p += 8;
					}
					if (z64Comp) {
						WriteLE64(cdExtra.data() + p, rec.compressedSize);
						p += 8;
					}
					if (z64Off) {
						WriteLE64(cdExtra.data() + p, rec.localHeaderOffset);
					}
				}
				if (rec.mtimeSec > 0 && rec.mtimeSec <= INT32_MAX) {
					size_t pos = cdExtra.size();
					cdExtra.resize(pos + 9);
					WriteLE16(cdExtra.data() + pos, kExtraIdExtTimestamp);
					WriteLE16(cdExtra.data() + pos + 2, 5);
					cdExtra[pos + 4] = 0x01;
					WriteLE32(cdExtra.data() + pos + 5, (uint32_t)rec.mtimeSec);
				}

				uint32_t unixMode = rec.isDirectory ? (0040755U << 16) | 0x10U : (0100644U << 16);
				uint8_t cd[46];
				memset(cd, 0, sizeof(cd));
				WriteLE32(cd + 0, kZipCentralHeaderSig);
				WriteLE16(cd + 4, (3 << 8) | ((z64Uncomp || z64Comp || z64Off) ? 45 : 20)); // Unix + version
				WriteLE16(cd + 6, (z64Uncomp || z64Comp || z64Off) ? 45 : 20);
				WriteLE16(cd + 8, kZipFlagUtf8);
				WriteLE16(cd + 10, rec.method);
				WriteLE16(cd + 12, rec.dosTime);
				WriteLE16(cd + 14, rec.dosDate);
				WriteLE32(cd + 16, rec.crc32Value);
				WriteLE32(cd + 20, z64Comp ? (uint32_t)kZip32Max : (uint32_t)rec.compressedSize);
				WriteLE32(cd + 24, z64Uncomp ? (uint32_t)kZip32Max : (uint32_t)rec.uncompressedSize);
				WriteLE16(cd + 28, (uint16_t)rec.nameUtf8.size());
				WriteLE16(cd + 30, (uint16_t)cdExtra.size());
				WriteLE16(cd + 32, 0);
				WriteLE16(cd + 34, 0);
				WriteLE16(cd + 36, 0);
				WriteLE32(cd + 38, unixMode);
				WriteLE32(cd + 42, z64Off ? (uint32_t)kZip32Max : (uint32_t)rec.localHeaderOffset);

				if (!WriteAllToFile(outFp, cd, sizeof(cd), error) ||
					!WriteAllToFile(outFp, (const uint8_t *)rec.nameUtf8.data(), rec.nameUtf8.size(), error) ||
					!WriteAllToFile(outFp, cdExtra.data(), cdExtra.size(), error)) {
					ok = NO;
					break;
				}
			}

			if (ok) {
				off_t cdEndSigned = ftello(outFp);
				if (cdEndSigned < 0 || (uint64_t)cdEndSigned < cdOffset) {
					ok = NO;
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Failed querying Central Directory end offset");
					}
				} else {
				uint64_t cdEnd = (uint64_t)cdEndSigned;
				uint64_t cdSize = cdEnd - cdOffset;
				uint64_t entryCount = (uint64_t)writtenEntries.size();
				BOOL needZip64Eocd = (entryCount >= kZip16Max || cdSize >= kZip32Max || cdOffset >= kZip32Max);

				if (needZip64Eocd) {
					uint64_t z64EocdOffset = cdEnd;
					uint8_t z64Eocd[56];
					memset(z64Eocd, 0, sizeof(z64Eocd));
					WriteLE32(z64Eocd + 0, kZip64EOCDSig);
					WriteLE64(z64Eocd + 4, 44);
					WriteLE16(z64Eocd + 12, (3 << 8) | 45);
					WriteLE16(z64Eocd + 14, 45);
					WriteLE64(z64Eocd + 24, entryCount);
					WriteLE64(z64Eocd + 32, entryCount);
					WriteLE64(z64Eocd + 40, cdSize);
					WriteLE64(z64Eocd + 48, cdOffset);

					uint8_t z64Loc[20];
					memset(z64Loc, 0, sizeof(z64Loc));
					WriteLE32(z64Loc + 0, kZip64LocatorSig);
					WriteLE32(z64Loc + 4, 0);
					WriteLE64(z64Loc + 8, z64EocdOffset);
					WriteLE32(z64Loc + 16, 1);

					if (!WriteAllToFile(outFp, z64Eocd, sizeof(z64Eocd), error) ||
						!WriteAllToFile(outFp, z64Loc, sizeof(z64Loc), error)) {
						ok = NO;
					}
				}

				if (ok) {
					uint8_t eocd[22];
					memset(eocd, 0, sizeof(eocd));
					WriteLE32(eocd + 0, kZipEOCDSig);
					WriteLE16(eocd + 8, entryCount >= kZip16Max ? (uint16_t)kZip16Max : (uint16_t)entryCount);
					WriteLE16(eocd + 10, entryCount >= kZip16Max ? (uint16_t)kZip16Max : (uint16_t)entryCount);
					WriteLE32(eocd + 12, cdSize >= kZip32Max ? (uint32_t)kZip32Max : (uint32_t)cdSize);
					WriteLE32(eocd + 16, cdOffset >= kZip32Max ? (uint32_t)kZip32Max : (uint32_t)cdOffset);

					if (!WriteAllToFile(outFp, eocd, sizeof(eocd), error)) {
						ok = NO;
					}
				}
				}
			}

			if (ok) {
				if (fflush(outFp) != 0 || fsync(fileno(outFp)) != 0) {
					ok = NO;
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Failed flushing output ZIP file");
					}
				} else {
					off_t endOff = ftello(outFp);
					finalArchiveBytes = endOff > 0 ? (uint64_t)endOff : 0;
				}
			}
		}
	}

	fclose(outFp);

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
				 processedBytes:totalUncompressed
					 totalBytes:totalSourceBytes
						  force:YES];

	return @{
		@"path": destination,
		@"format": @"zip",
		@"entryCount": @((double)processedEntries),
		@"uncompressedBytes": @((double)totalUncompressed),
		@"compressedBytes": @((double)finalArchiveBytes),
	};
}

NSDictionary<NSString *, id> * _Nullable RNArchiveUnzipFile(
	NSString *rawSource,
	NSString *rawDestination,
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

	struct stat st;
	if (stat(source.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(errNo == ENOENT ? @"ENOENT" : @"EIO", [NSString stringWithFormat:@"ZIP archive not found: %@", source]);
		}
		return nil;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Source path is a directory: %@", source]);
		}
		return nil;
	}
	uint64_t fileSize = (uint64_t)st.st_size;

	FILE *fp = fopen(source.fileSystemRepresentation, "rb");
	if (fp == nullptr) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open ZIP archive (%s): %@", strerror(errNo), source]);
		}
		return nil;
	}

	std::vector<ZipCDEntry> cdEntries;
	if (!ParseZipCentralDirectory(fp, fileSize, maxEntries, ctx, cdEntries, error)) {
		fclose(fp);
		return nil;
	}

	NSString *canonicalDest = RNArchiveEnsureDestinationDirectory(destination, error);
	if (canonicalDest == nil) {
		fclose(fp);
		return nil;
	}

	int64_t totalExpectedBytes = 0;
	for (const auto &entry : cdEntries) {
		if (!entry.isDirectory && !entry.isSymlink) {
			if (entry.uncompressedSize <= (uint64_t)(INT64_MAX - totalExpectedBytes)) {
				totalExpectedBytes += (int64_t)entry.uncompressedSize;
			}
		}
	}

	std::vector<uint8_t> inBuf(RNArchiveStreamBufferSize);
	std::vector<uint8_t> outBuf(RNArchiveStreamBufferSize);
	int64_t totalEntries = (int64_t)cdEntries.size();
	int64_t extractedEntries = 0;
	int64_t totalBytesWritten = 0;
	BOOL ok = YES;

	for (const auto &entry : cdEntries) {
		if (![ctx checkCancelled:error]) {
			ok = NO;
			break;
		}

		if (entry.rawName.find('\0') != std::string::npos) {
			if (error) {
				*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", @"Archive entry path contains NUL byte");
			}
			ok = NO;
			break;
		}
		NSString *rawNameNS = DecodeZipName(entry.rawName);

		if (entry.isEncrypted) {
			if (error) {
				*error = RNArchiveMakeError(@"EENCRYPTED", [NSString stringWithFormat:@"Encrypted ZIP entry is not supported: %@", rawNameNS]);
			}
			ok = NO;
			break;
		}

		if (entry.isSymlink) {
			if (rejectSymlinks) {
				if (error) {
					*error = RNArchiveMakeError(@"EUNSUPPORTED", [NSString stringWithFormat:@"Symlink entry rejected by policy: %@", rawNameNS]);
				}
				ok = NO;
				break;
			}
			continue;
		}

		if (entry.method != kZipMethodStore && entry.method != kZipMethodDeflate) {
			if (error) {
				*error = RNArchiveMakeError(@"EUNSUPPORTED", [NSString stringWithFormat:@"Unsupported ZIP compression method (%u) for entry: %@", entry.method, rawNameNS]);
			}
			ok = NO;
			break;
		}

		NSString *normalizedRel = nil;
		BOOL skipEmptyRoot = NO;
		NSString *resolvedPath = RNArchiveValidateAndResolveExtractionPath(
			rawNameNS,
			canonicalDest,
			entry.isDirectory,
			&normalizedRel,
			&skipEmptyRoot,
			error
		);
		if (resolvedPath == nil) {
			ok = NO;
			break;
		}
		if (skipEmptyRoot) {
			continue;
		}

		if (entry.isDirectory) {
			if (!RNArchiveCreateExtractionDirectory(resolvedPath, canonicalDest, error)) {
				ok = NO;
				break;
			}
			RNArchiveSetFileMtime(resolvedPath, entry.mtimeSeconds);
			extractedEntries += 1;
			[ctx reportProgressForEntry:normalizedRel
					   processedEntries:extractedEntries
						   totalEntries:totalEntries
						 processedBytes:totalBytesWritten
							 totalBytes:totalExpectedBytes
								  force:NO];
			continue;
		}

		// Read and validate Local File Header to locate data payload.
		if (fileSize < 30 || entry.localHeaderOffset > fileSize - 30 || fseeko(fp, (off_t)entry.localHeaderOffset, SEEK_SET) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"ZIP local header offset out of bounds: %@", normalizedRel]);
			}
			ok = NO;
			break;
		}
		uint8_t lfh[30];
		if (fread(lfh, 1, 30, fp) != 30 || ReadLE32(lfh) != kZipLocalHeaderSig) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Invalid ZIP local file header signature: %@", normalizedRel]);
			}
			ok = NO;
			break;
		}
		uint16_t lfhFlags = ReadLE16(lfh + 6);
		if ((lfhFlags & kZipFlagEncrypted) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EENCRYPTED", [NSString stringWithFormat:@"Encrypted ZIP entry is not supported: %@", normalizedRel]);
			}
			ok = NO;
			break;
		}

		uint64_t lfhNameLen = ReadLE16(lfh + 26);
		uint64_t lfhExtraLen = ReadLE16(lfh + 28);
		uint64_t dataOffset = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
		if (dataOffset > fileSize || entry.compressedSize > fileSize - dataOffset) {
			if (error) {
				*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"ZIP entry payload exceeds file bounds: %@", normalizedRel]);
			}
			ok = NO;
			break;
		}
		if (fseeko(fp, (off_t)dataOffset, SEEK_SET) != 0) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed seeking to ZIP entry payload");
			}
			ok = NO;
			break;
		}

		int fd = RNArchiveOpenSafeExtractionFile(resolvedPath, canonicalDest, overwrite, error);
		if (fd < 0) {
			ok = NO;
			break;
		}

		auto writeChunkToFd = [&](const uint8_t *buf, size_t len) -> BOOL {
			if (maxTotalBytes > 0 && (int64_t)len > (maxTotalBytes - totalBytesWritten)) {
				if (error) {
					*error = RNArchiveMakeError(@"ELIMIT_EXCEEDED", [NSString stringWithFormat:@"Extracted size exceeds maxTotalBytes (%lld)", maxTotalBytes]);
				}
				return NO;
			}
			size_t done = 0;
			while (done < len) {
				ssize_t w = ::write(fd, buf + done, len - done);
				if (w < 0) {
					if (errno == EINTR) {
						continue;
					}
					if (error) {
						*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed writing extracted file: %@", resolvedPath]);
					}
					return NO;
				}
				done += (size_t)w;
			}
			totalBytesWritten += (int64_t)len;
			return YES;
		};

		uLong runningCrc = crc32(0L, Z_NULL, 0);
		uint64_t entryWritten = 0;
		uint64_t remainingComp = entry.compressedSize;
		BOOL entryOk = YES;

		if (entry.method == kZipMethodStore) {
			while (remainingComp > 0) {
				if (![ctx checkCancelled:error]) {
					entryOk = NO;
					break;
				}
				size_t chunk = (size_t)std::min<uint64_t>((uint64_t)inBuf.size(), remainingComp);
				if (fread(inBuf.data(), 1, chunk, fp) != chunk) {
					if (error) {
						*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Unexpected EOF reading ZIP entry: %@", normalizedRel]);
					}
					entryOk = NO;
					break;
				}
				runningCrc = crc32(runningCrc, inBuf.data(), (uInt)chunk);
				if (!writeChunkToFd(inBuf.data(), chunk)) {
					entryOk = NO;
					break;
				}
				remainingComp -= chunk;
				entryWritten += chunk;

				[ctx reportProgressForEntry:normalizedRel
						   processedEntries:extractedEntries
							   totalEntries:totalEntries
							 processedBytes:totalBytesWritten
								 totalBytes:totalExpectedBytes
									  force:NO];
			}
		} else {
			z_stream zs;
			memset(&zs, 0, sizeof(zs));
			if (inflateInit2(&zs, -MAX_WBITS) != Z_OK) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed initializing ZIP inflate stream");
				}
				entryOk = NO;
			} else {
				BOOL reachedEnd = NO;
				while (entryOk && !reachedEnd) {
					if (![ctx checkCancelled:error]) {
						entryOk = NO;
						break;
					}
					if (zs.avail_in == 0) {
						if (remainingComp == 0) {
							break;
						}
						size_t chunk = (size_t)std::min<uint64_t>((uint64_t)inBuf.size(), remainingComp);
						if (fread(inBuf.data(), 1, chunk, fp) != chunk) {
							if (error) {
								*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Unexpected EOF inflating ZIP entry: %@", normalizedRel]);
							}
							entryOk = NO;
							break;
						}
						remainingComp -= chunk;
						zs.next_in = inBuf.data();
						zs.avail_in = (uInt)chunk;
					}

					do {
						if (![ctx checkCancelled:error]) {
							entryOk = NO;
							break;
						}
						zs.next_out = outBuf.data();
						zs.avail_out = (uInt)outBuf.size();
						int zRet = inflate(&zs, Z_NO_FLUSH);
						if (zRet != Z_OK && zRet != Z_STREAM_END && zRet != Z_BUF_ERROR) {
							if (error) {
								*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Corrupt DEFLATE data in ZIP entry: %@", normalizedRel]);
							}
							entryOk = NO;
							break;
						}
						size_t produced = outBuf.size() - zs.avail_out;
						if (produced > 0) {
							runningCrc = crc32(runningCrc, outBuf.data(), (uInt)produced);
							if (!writeChunkToFd(outBuf.data(), produced)) {
								entryOk = NO;
								break;
							}
							entryWritten += produced;
						}
						if (zRet == Z_STREAM_END) {
							reachedEnd = YES;
							break;
						}
					} while (zs.avail_out == 0 && entryOk);

					[ctx reportProgressForEntry:normalizedRel
							   processedEntries:extractedEntries
								   totalEntries:totalEntries
								 processedBytes:totalBytesWritten
									 totalBytes:totalExpectedBytes
										  force:NO];
				}
				inflateEnd(&zs);
				if (entryOk && !reachedEnd) {
					if (error) {
						*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Truncated DEFLATE stream in ZIP entry: %@", normalizedRel]);
					}
					entryOk = NO;
				}
			}
		}

		close(fd);

		if (entryOk) {
			if ((uint32_t)runningCrc != entry.crc32Value || entryWritten != entry.uncompressedSize) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"CRC-32 or size mismatch for ZIP entry: %@", normalizedRel]);
				}
				entryOk = NO;
			}
		}

		if (!entryOk) {
			RNArchiveRemoveFileQuietly(resolvedPath);
			ok = NO;
			break;
		}

		RNArchiveSetFileMtime(resolvedPath, entry.mtimeSeconds);
		extractedEntries += 1;
		[ctx reportProgressForEntry:normalizedRel
				   processedEntries:extractedEntries
					   totalEntries:totalEntries
					 processedBytes:totalBytesWritten
						 totalBytes:totalExpectedBytes
							  force:NO];
	}

	fclose(fp);

	if (!ok) {
		return nil;
	}

	[ctx reportProgressForEntry:@""
			   processedEntries:extractedEntries
				   totalEntries:extractedEntries
				 processedBytes:totalBytesWritten
					 totalBytes:totalExpectedBytes
						  force:YES];

	return @{
		@"path": destination,
		@"format": @"zip",
		@"entryCount": @((double)extractedEntries),
		@"bytesWritten": @((double)totalBytesWritten),
	};
}
