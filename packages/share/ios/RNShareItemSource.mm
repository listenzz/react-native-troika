#import "RNShareItemSource.h"

#import <LinkPresentation/LinkPresentation.h>

@implementation RNShareItemSource {
	id _item;
	NSString * _Nullable _title;
	NSString * _Nullable _subject;
	BOOL _includeLinkMetadata;
}

- (instancetype)initWithItem:(id)item
					   title:(nullable NSString *)title
					 subject:(nullable NSString *)subject
		 includeLinkMetadata:(BOOL)includeLinkMetadata {
	if (self = [super init]) {
		_item = item;
		_title = [title copy];
		_subject = [subject copy];
		_includeLinkMetadata = includeLinkMetadata;
	}
	return self;
}

- (id)activityViewControllerPlaceholderItem:(UIActivityViewController *)activityViewController {
	return _item;
}

- (nullable id)activityViewController:(UIActivityViewController *)activityViewController
				  itemForActivityType:(nullable UIActivityType)activityType {
	return _item;
}

- (NSString *)activityViewController:(UIActivityViewController *)activityViewController
			  subjectForActivityType:(nullable UIActivityType)activityType {
	return _subject ?: @"";
}

- (nullable LPLinkMetadata *)activityViewControllerLinkMetadata:(UIActivityViewController *)activityViewController {
	if (!_includeLinkMetadata || _title.length == 0) {
		return nil;
	}
	LPLinkMetadata *metadata = [[LPLinkMetadata alloc] init];
	metadata.title = _title;
	if ([_item isKindOfClass:[NSURL class]]) {
		NSURL *url = (NSURL *)_item;
		metadata.originalURL = url;
		if (!url.isFileURL) {
			metadata.URL = url;
		}
	}
	return metadata;
}

@end
