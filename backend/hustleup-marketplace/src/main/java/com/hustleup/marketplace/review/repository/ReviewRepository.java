/**
 * Spring Data JPA repository for {@link Review} entities.
 *
 * <p>Extending {@link JpaRepository}{@code <Review, UUID>} gives full CRUD support out of
 * the box. The additional methods declared here cover the two main use cases:
 * <ol>
 *   <li>Fetching all reviews written about a specific user (for their public profile)</li>
 *   <li>Aggregating review statistics (average rating, count) used in listing and
 *       recommendation scoring</li>
 * </ol>
 *
 * <p>The aggregation query ({@link #averageRatingForUser}) returns a {@link Double} rather
 * than a primitive {@code double} so that it can be {@code null} when a user has no reviews
 * yet — callers check for null and fall back to 0.0.
 */
package com.hustleup.marketplace.review.repository;

import com.hustleup.marketplace.review.model.Review;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.UUID;

// JpaRepository<Review, UUID>: manages Review entities with UUID primary keys.
public interface ReviewRepository extends JpaRepository<Review, UUID> {

    /**
     * Returns all reviews written <em>about</em> a specific user, newest first.
     *
     * <p>Spring derives the query from the method name:
     * {@code findBy} + {@code ReviewedId} (field) + {@code OrderByCreatedAtDesc} (sort).
     * Used to display a user's review feed on their public profile page.
     *
     * @param reviewedId the UUID of the user who was reviewed
     * @return list of reviews received by this user, sorted by creation date descending
     */
    List<Review> findByReviewedIdOrderByCreatedAtDesc(UUID reviewedId);

    /**
     * Checks whether a review already exists for a given booking.
     *
     * <p>Used as a guard in the review creation endpoint to enforce the "one review per
     * booking" rule at the application level (in addition to the database UNIQUE constraint).
     * Returning early from the application layer gives a more descriptive error message than
     * the constraint violation would.
     *
     * @param bookingId the UUID of the booking to check
     * @return {@code true} if a review has already been submitted for this booking
     */
    boolean existsByBookingId(UUID bookingId);

    /**
     * Whether this particular person has already reviewed this booking.
     *
     * <p>This is the check that actually guards review creation. {@link #existsByBookingId}
     * asks "has anyone reviewed this booking", which was the wrong question for a two-sided
     * marketplace — it let the first reviewer lock out the counterparty.
     */
    boolean existsByBookingIdAndReviewerId(UUID bookingId, UUID reviewerId);

    /** Every review attached to a booking — at most one per party. */
    List<Review> findByBookingId(UUID bookingId);

    /**
     * Whether this reviewer has already reviewed this storefront order.
     *
     * <p>The storefront counterpart of {@link #existsByBookingIdAndReviewerId}. Scoped to the
     * reviewer rather than the order alone for the same reason: both sides of a sale may
     * review it, and asking only "has anyone reviewed this order" would let whichever of them
     * went first silently consume the other's turn.
     */
    boolean existsByShopOrderIdAndReviewerId(UUID shopOrderId, UUID reviewerId);

    /** Every review this reviewer has left against the given storefront orders. */
    List<Review> findByReviewerIdAndShopOrderIdIn(UUID reviewerId, List<UUID> shopOrderIds);

    /**
     * Reviews the given person has written across a set of bookings. Used to work out which
     * of someone's completed transactions are still awaiting their review, in one query
     * rather than one per booking.
     */
    List<Review> findByReviewerIdAndBookingIdIn(UUID reviewerId, List<UUID> bookingIds);

    /**
     * Counts the total number of reviews received by a user.
     *
     * <p>Used to display the review count on listing cards and seller profiles, and as
     * part of the quality score in the recommendation algorithm.
     *
     * @param reviewedId the UUID of the user who was reviewed
     * @return the number of reviews this user has received
     */
    int countByReviewedId(UUID reviewedId);

    /**
     * Computes the average star rating for all reviews received by a specific user.
     *
     * <p>Uses a JPQL {@code AVG()} aggregate function. Unlike Spring's derived query
     * feature, aggregation functions require an explicit {@code @Query} annotation because
     * Spring cannot infer them from the method name alone.
     *
     * <p>Returns {@code null} (not 0.0) when the user has received no reviews at all,
     * because {@code AVG()} of an empty set is SQL NULL. Callers should check for null
     * and substitute a default of 0.0.
     *
     * @param userId the UUID of the user whose reviews are averaged
     * @return the average rating as a {@link Double}, or {@code null} if no reviews exist
     */
    @Query("SELECT AVG(r.rating) FROM Review r WHERE r.reviewedId = :userId")
    Double averageRatingForUser(@Param("userId") UUID userId);

    /**
     * Rating aggregates for every reviewed user at once: {@code [userId, avgRating, count]}.
     *
     * <p>The per-user {@link #averageRatingForUser} above is fine for a single profile, but
     * the leaderboard scores every seller in one go — this keeps that a single query instead
     * of N.
     */
    @Query("SELECT r.reviewedId, AVG(r.rating), COUNT(r) FROM Review r GROUP BY r.reviewedId")
    List<Object[]> ratingTotalsByUser();

    /** Rating totals for just the sellers displayed in a collection. */
    @Query("SELECT r.reviewedId, AVG(r.rating), COUNT(r) FROM Review r WHERE r.reviewedId IN :userIds GROUP BY r.reviewedId")
    List<Object[]> ratingTotalsForUsers(@Param("userIds") java.util.Collection<UUID> userIds);
}
