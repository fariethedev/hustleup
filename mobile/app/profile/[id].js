import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, Share, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { Feather } from '../../src/components/native/Icon';
import { usersApi, listingsApi, reviewsApi, followsApi } from '../../src/api/client';
import { selectUser } from '../../src/store/authSlice';
import { Screen, Notice, BackButton, usePalette } from '../../src/components/native/Kit';
import { ListingCard } from '../../src/components/native/DiscoveryCards';
import PremiumBadge from '../../src/components/PremiumBadge';
import CreateListingModal from '../../src/components/listings/CreateListingModal';
import { mediaUrl } from '../../src/utils/media';

export default function UserProfileScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams();
  const router = useRouter(), colors = usePalette();
  const me = useSelector(selectUser);
  const own = String(me?.id) === String(id);
  const [profile, setProfile] = useState(null), [rel, setRel] = useState(null);
  const [followsYou, setFollowsYou] = useState(false);
  const [listings, setListings] = useState([]), [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [tab, setTab] = useState('Listings');
  const [creating, setCreating] = useState(false);
  const [people, setPeople] = useState(null), [peopleLoading, setPeopleLoading] = useState(false), [peopleError, setPeopleError] = useState('');
  const generation = useRef(0), followLock = useRef(false), peopleGeneration = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(''); setRel(null); setFollowsYou(false);
    try {
      const user = (await usersApi.getProfile(id)).data;
      const [relationship, followers, goods, ratings] = await Promise.allSettled([
        followsApi.relationship(id),
        me?.id && !own ? followsApi.getMyFollowers() : Promise.resolve({ data: [] }),
        listingsApi.getByUser(id), reviewsApi.forUser(id),
      ]);
      if (request !== generation.current) return;
      setProfile(user);
      setRel(relationship.status === 'fulfilled' ? relationship.value.data : null);
      setFollowsYou(followers.status === 'fulfilled' && Array.isArray(followers.value.data) && followers.value.data.some(p => String(p.id || p.userId || p) === String(id)));
      setListings(goods.status === 'fulfilled' && Array.isArray(goods.value.data) ? goods.value.data : []);
      setReviews(ratings.status === 'fulfilled' && Array.isArray(ratings.value.data) ? ratings.value.data : []);
      if (relationship.status === 'rejected' || goods.status === 'rejected' || ratings.status === 'rejected') setError('Some profile information could not be loaded. Please retry.');
    } catch { if (request === generation.current) { setProfile(null); setError('Could not load this profile. Please retry.'); } }
    finally { if (request === generation.current) setLoading(false); }
  }, [id, me, own]);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; generation.current++; };
  }, [load]);
  const follow = async () => {
    if (!me) { router.push('/login'); return; }
    if (followLock.current || !rel || own || rel.blocked || rel.blockedBy) return;
    followLock.current = true; setBusy(true);
    const request = generation.current;
    try {
      if (rel.isFollowing || rel.followRequested) await followsApi.unfollow(id);
      else await followsApi.follow(id);
      const result = await followsApi.relationship(id);
      if (request === generation.current) {
        setRel(result.data);
        if (profile.privateAccount && result.data.isFollowing && !rel.isFollowing) await load();
      }
    } catch (e) { Alert.alert('Could not update follow status', e.response?.data?.error || 'Please retry.'); }
    finally { followLock.current = false; setBusy(false); }
  };
  const openPeople = async kind => {
    const request = ++peopleGeneration.current;
    setPeople({ kind, rows: [] }); setPeopleLoading(true); setPeopleError('');
    try {
      const { data } = await (kind === 'Followers' ? followsApi.getMyFollowers() : followsApi.getMyFollowing());
      if (request === peopleGeneration.current) setPeople({ kind, rows: Array.isArray(data) ? data : [] });
    } catch { if (request === peopleGeneration.current) setPeopleError('Could not load this list.'); }
    finally { if (request === peopleGeneration.current) setPeopleLoading(false); }
  };
  const closePeople = () => { peopleGeneration.current++; setPeople(null); };
  const restricted = !own && (profile?.privateAccount && !rel?.isFollowing || rel?.blocked || rel?.blockedBy);
  const followLabel = rel?.isFollowing ? 'Following' : rel?.followRequested ? 'Requested' : followsYou ? 'Follow back' : profile?.privateAccount ? 'Request to follow' : 'Follow';
  const following = !!(rel?.isFollowing || rel?.followRequested);
  const cardW = (width - 32 - 12) / 2;
  const name = profile ? (profile.fullName || profile.username || 'Member') : '';
  const message = () => (me ? router.push({ pathname: '/(tabs)/messages', params: { partnerId: id, partnerName: profile.fullName || profile.username, partnerAvatar: profile.avatarUrl || '' } }) : router.push('/login'));
  const share = () => Share.share({ message: `${name} on HustleSpace: https://hustlespace.space/profile/${id}` });
  const stats = [
    ['Followers', rel?.followers, own && !restricted && !!rel],
    ['Following', rel?.following, own && !restricted && !!rel],
    ['Listings', listings.length, false],
    ['Rating', profile?.avgRating != null && Number(profile.avgRating) > 0 ? Number(profile.avgRating).toFixed(1) : null, false],
  ];

  const meta = [profile?.username ? `@${profile.username}` : null, profile?.city].filter(Boolean).join(' · ');
  const divider = <View style={{ height: 1, backgroundColor: colors.line }} />;
  // The cover runs up under the status bar, so the top inset is added to its height.
  const coverH = Math.round(width * 0.62) + insets.top;

  return <Screen back showHeader={false} fullBleed>
    {profile && <StatusBar style="light" />}
    {loading ? <View style={{ paddingTop: 60 + insets.top }}><Notice loading message="Loading profile…" /></View> : <>
      {!profile && <View style={{ paddingTop: 50 + insets.top, gap: 12 }}><BackButton /><Notice message={error || 'This profile is unavailable.'} onRetry={load} /></View>}
      {profile && <>
        {/* Cover leads, like a listing's photos. */}
        <View style={{ marginHorizontal: -20, marginTop: -20, height: coverH, backgroundColor: colors.purpleSoft }}>
          {profile.shopBannerUrl ? <Image source={{ uri: mediaUrl(profile.shopBannerUrl) }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
            : <LinearGradient colors={[colors.purple, '#4C1D95']} style={{ flex: 1 }} />}
          <View style={{ position: 'absolute', top: insets.top + 8, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between' }}>
            <BackButton overlay />
            <Pressable onPress={share} accessibilityRole="button" accessibilityLabel="Share profile" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="share-2" size={18} color="#FFF" />
            </Pressable>
          </View>
        </View>

        {/* Details on a sheet over the bottom of the cover; the avatar sits on its edge. */}
        <View style={{ marginHorizontal: -20, marginTop: -44, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.bg, paddingHorizontal: 20, gap: 18 }}>
          <View style={{ marginTop: -46, width: 96, height: 96, borderRadius: 48, borderWidth: 4, borderColor: colors.bg, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {profile.avatarUrl ? <Image source={{ uri: mediaUrl(profile.avatarUrl) }} style={{ width: '100%', height: '100%' }} />
              : <Text style={{ color: colors.purple, fontSize: 38, fontWeight: '900' }}>{name[0].toUpperCase()}</Text>}
          </View>

          <View style={{ gap: 6, marginTop: -6 }}>
            {!!meta && <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600' }}>{meta}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text numberOfLines={2} style={{ color: colors.text, fontSize: 26, fontWeight: '800', lineHeight: 32, flexShrink: 1 }}>{name}</Text>
              {profile.idVerified && <Feather name="badge-check" size={20} color={colors.purple} accessibilityLabel="Verified" />}
              <PremiumBadge active={profile.premium} />
            </View>
            {(followsYou || profile.privateAccount) && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {followsYou && <View style={{ paddingHorizontal: 10, height: 24, borderRadius: 12, backgroundColor: colors.soft, justifyContent: 'center' }}><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Follows you</Text></View>}
              {profile.privateAccount && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 24, borderRadius: 12, backgroundColor: colors.soft }}><Feather name="lock" size={12} color={colors.muted} /><Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>Private</Text></View>}
            </View>}
            {!!profile.bio && <Text style={{ color: colors.text, fontSize: 15, lineHeight: 23, marginTop: 4 }}>{profile.bio}</Text>}
          </View>

          {/* Actions, in the listing page's seller-row style. */}
          {own ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={() => router.push('/profile/edit')} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
                <Feather name="pencil" size={16} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Edit profile</Text>
              </Pressable>
              <Pressable onPress={() => setCreating(true)} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 24, backgroundColor: colors.lime, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
                <Feather name="plus" size={16} color={colors.onLime} /><Text style={{ color: colors.onLime, fontWeight: '800', fontSize: 15 }}>Add listing</Text>
              </Pressable>
            </View>
          ) : rel?.blocked || rel?.blockedBy ? (
            <Text style={{ color: colors.muted, fontSize: 14 }}>This connection is unavailable.</Text>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={follow} disabled={busy || (!!me && !rel)} accessibilityRole="button" accessibilityState={{ selected: following, busy }}
                style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 24, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: following ? colors.soft : colors.text, opacity: busy ? 0.6 : pressed ? 0.85 : 1 })}>
                <Feather name={rel?.isFollowing ? 'check' : rel?.followRequested ? 'clock' : 'user-plus'} size={16} color={following ? colors.text : colors.bg} />
                <Text style={{ color: following ? colors.text : colors.bg, fontWeight: '700', fontSize: 15 }}>{followLabel}</Text>
              </Pressable>
              <Pressable onPress={message} accessibilityRole="button" accessibilityLabel={`Message ${name}`}
                style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
                <Feather name="message-circle" size={19} color={colors.text} />
              </Pressable>
            </View>
          )}

          {/* Stats in a plain row, no box. */}
          <View style={{ flexDirection: 'row' }}>
            {stats.map(([label, value, tappable], i) => (
              <Pressable key={label} disabled={!tappable} onPress={() => openPeople(label)} accessibilityRole={tappable ? 'button' : 'text'} accessibilityLabel={`${value ?? 'no'} ${label}`}
                style={{ flex: 1, alignItems: 'flex-start', gap: 2, paddingLeft: i ? 12 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.line }}>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '900' }}>{label === 'Rating' && value ? `★ ${value}` : value ?? '–'}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {divider}

          {!!error && <Notice message={error} onRetry={load} />}

          {restricted ? (
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 28 }}>
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="lock" size={24} color={colors.muted} /></View>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{profile.privateAccount ? 'This account is private' : 'Content unavailable'}</Text>
              <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>{profile.privateAccount ? 'Follow them to see their listings and reviews once they approve.' : 'You can’t see this profile’s content.'}</Text>
            </View>
          ) : <>
            {/* Underline tabs. */}
            <View style={{ flexDirection: 'row', gap: 24, borderBottomWidth: 1, borderBottomColor: colors.line, marginTop: -6 }} accessibilityRole="tablist">
              {[['Listings', listings.length], ['Reviews', reviews.length]].map(([value, count]) => {
                const on = tab === value;
                return <Pressable key={value} onPress={() => setTab(value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: on ? colors.text : 'transparent', marginBottom: -1 }}>
                  <Text style={{ color: on ? colors.text : colors.muted, fontWeight: '800', fontSize: 16 }}>{value}</Text>
                  <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 13 }}>{count}</Text>
                </Pressable>;
              })}
            </View>
            {tab === 'Listings' ? (listings.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {listings.map(item => <ListingCard key={item.id} item={item} onOpen={() => router.push('/listing/' + item.id)} style={{ width: cardW }} />)}
              </View>
            ) : <EmptyState icon="tag" title={own ? 'You have no listings yet' : 'No listings yet'} body={own ? 'Add something to sell, a service or an event.' : 'Check back later.'} colors={colors} />)
              : (reviews.length ? <View>{reviews.map((review, index) => (
                <View key={review.id || index}>
                  {index > 0 && divider}
                  <View style={{ paddingVertical: 14, gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.purple, fontWeight: '900' }}>{(review.reviewerName || review.authorName || '?')[0].toUpperCase()}</Text></View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }} numberOfLines={1}>{review.reviewerName || review.authorName || 'Customer'}</Text>
                        {!!review.createdAt && <Text style={{ color: colors.muted, fontSize: 12 }}>{new Date(review.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</Text>}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 1 }} accessibilityLabel={`${review.rating} out of 5 stars`}>
                        {[1, 2, 3, 4, 5].map(n => <Feather key={n} name="star" size={14} color={n <= review.rating ? '#D97706' : colors.line} fill={n <= review.rating ? '#D97706' : 'none'} />)}
                      </View>
                    </View>
                    {!!(review.comment || review.content) && <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{review.comment || review.content}</Text>}
                  </View>
                </View>
              ))}</View> : <EmptyState icon="star" title="No reviews yet" body="Reviews appear after completed orders and bookings." colors={colors} />)}
          </>}
        </View>
      </>}
    </>}
    <CreateListingModal visible={creating} onClose={() => setCreating(false)} onCreated={load} />
    <Modal visible={!!people} animationType="slide" onRequestClose={closePeople} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
          <BackButton onPress={closePeople} label="Back to profile" />
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{people?.kind}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
          {peopleLoading ? <Notice loading message="Loading…" /> : peopleError ? <Notice message={peopleError} onRetry={() => openPeople(people.kind)} /> : !people?.rows.length ? <Notice message="No accounts yet." /> : people.rows.map(person => (
            <Pressable key={person.id || person.userId} accessibilityRole="button" onPress={() => { closePeople(); router.push('/profile/' + (person.id || person.userId)); }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
                {person.avatarUrl ? <Image source={{ uri: mediaUrl(person.avatarUrl) }} style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: colors.purple, fontWeight: '900' }}>{(person.fullName || person.username || '?')[0].toUpperCase()}</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>{person.fullName || person.username || 'Member'}</Text>
                {!!person.username && <Text style={{ color: colors.muted, fontSize: 13 }}>@{person.username}</Text>}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </Screen>;
}

function EmptyState({ icon, title, body, colors }) {
  return (
    <View style={{ alignItems: 'center', gap: 6, padding: 26, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
      <Feather name={icon} size={24} color={colors.muted} />
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{title}</Text>
      <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>{body}</Text>
    </View>
  );
}
